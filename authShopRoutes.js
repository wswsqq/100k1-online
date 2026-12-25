const express = require("express");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const multer = require("multer");
const { pool, query } = require("./db");

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // до 5 МБ (включая GIF)
});

const MIME_TO_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: "Необходим вход в аккаунт" });
  }
  next();
}

// Регистрация + 100 стартового золота
router.post("/auth/register", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");

    if (!/^[a-zA-Z0-9_а-яА-ЯёЁ]{3,20}$/.test(username)) {
      return res.status(400).json({ error: "Ник: 3–20 символов (буквы, цифры, _)" });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Пароль минимум 6 символов" });
    }

    const exists = await query(
      "select id from users where lower(username) = lower($1)",
      [username]
    );
    if (exists.rows.length) {
      return res.status(409).json({ error: "Такой ник уже занят" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const client = await pool.connect();

    try {
      await client.query("begin");
      const userRes = await client.query(
        `insert into users (username, password_hash, gold, equipped)
         values ($1, $2, 100, '{}'::jsonb)
         returning id, username, gold, avatar_url, equipped`,
        [username, passwordHash]
      );
      const user = userRes.rows[0];

      await client.query(
        `insert into gold_ledger (user_id, delta, reason)
         values ($1, 100, 'welcome_bonus')`,
        [user.id]
      );
      await client.query("commit");

      req.session.userId = user.id;
      return res.status(201).json({ user });
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    console.error("register error:", e);
    return res.status(500).json({ error: "Ошибка регистрации" });
  }
});

// Вход
router.post("/auth/login", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");

    const r = await query(
      `select id, username, password_hash, gold, avatar_url, equipped
       from users where lower(username) = lower($1)`,
      [username]
    );
    const user = r.rows[0];
    if (!user) return res.status(401).json({ error: "Неверный ник или пароль" });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: "Неверный ник или пароль" });

    req.session.userId = user.id;
    delete user.password_hash;
    return res.json({ user });
  } catch (e) {
    console.error("login error:", e);
    return res.status(500).json({ error: "Ошибка входа" });
  }
});

// Выход
router.post("/auth/logout", (req, res) => {
  req.session?.destroy(() => {});
  res.json({ ok: true });
});

// Текущий профиль + инвентарь
router.get("/profile/me", requireAuth, async (req, res) => {
  try {
    const uRes = await query(
      `select id, username, gold, avatar_url, equipped, created_at
       from users where id = $1`,
      [req.session.userId]
    );
    if (!uRes.rows.length) return res.status(404).json({ error: "Аккаунт не найден" });

    const invRes = await query(
      `select i.id, i.title, i.category, i.price_gold, i.config, ui.acquired_at
       from user_inventory ui
       join items i on i.id = ui.item_id
       where ui.user_id = $1
       order by ui.acquired_at desc`,
      [req.session.userId]
    );

    return res.json({ user: uRes.rows[0], inventory: invRes.rows });
  } catch (e) {
    console.error("profile/me error:", e);
    return res.status(500).json({ error: "Ошибка загрузки профиля" });
  }
});

// Обновить аватар по ссылке или эмодзи
router.post("/profile/avatar", requireAuth, async (req, res) => {
  try {
    const raw = String(req.body?.avatarUrl || "").trim();
    if (!raw) return res.status(400).json({ error: "Пустой аватар" });

    const isSafeUrl = /^https?:\/\/[^\s"'<>]+$/i.test(raw) || raw.startsWith("/");
    const isShortEmoji = [...raw].length <= 8 && !/[<>]/.test(raw);
    if (!isSafeUrl && !isShortEmoji) {
      return res.status(400).json({ error: "Некорректный формат аватара" });
    }

    const r = await query(
      `update users
       set avatar_url = $1
       where id = $2
       returning id, username, gold, avatar_url, equipped`,
      [raw.slice(0, 500), req.session.userId]
    );

    if (!r.rows.length) return res.status(404).json({ error: "Аккаунт не найден" });
    return res.json({ ok: true, user: r.rows[0] });
  } catch (e) {
    console.error("avatar update error:", e);
    return res.status(500).json({ error: "Ошибка сохранения аватара" });
  }
});

// Загрузка фото или GIF с ПК в Supabase Storage
router.post("/profile/avatar-upload", requireAuth, upload.single("file"), async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: "Файл не выбран" });

    const ext = MIME_TO_EXT[file.mimetype];
    if (!ext) {
      return res.status(400).json({ error: "Поддерживаются только PNG, JPG, WEBP и GIF" });
    }

    const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    if (!supabaseUrl || !serviceKey) {
      return res.status(500).json({ error: "Не настроены SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY на Render" });
    }

    const bucket = "avatars";
    const fileName = `${req.session.userId}/${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${ext}`;

    const uploadRes = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${fileName}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        "Content-Type": file.mimetype,
        "x-upsert": "true",
      },
      body: file.buffer,
    });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      console.error("storage upload error:", errText);
      return res.status(502).json({ error: "Не удалось загрузить файл в Supabase Storage" });
    }

    const publicUrl = `${supabaseUrl}/storage/v1/object/public/${bucket}/${fileName}`;

    const r = await query(
      `update users
       set avatar_url = $1
       where id = $2
       returning id, username, gold, avatar_url, equipped`,
      [publicUrl, req.session.userId]
    );

    if (!r.rows.length) return res.status(404).json({ error: "Аккаунт не найден" });
    return res.json({ ok: true, avatarUrl: publicUrl, user: r.rows[0] });
  } catch (e) {
    console.error("avatar-upload error:", e);
    return res.status(500).json({ error: "Ошибка загрузки аватара" });
  }
});

// Витрина магазина
router.get("/shop", async (req, res) => {
  try {
    const r = await query(
      "select id, title, category, price_gold, config from items order by category, price_gold asc"
    );
    return res.json({ items: r.rows });
  } catch (e) {
    console.error("shop error:", e);
    return res.status(500).json({ error: "Ошибка загрузки магазина" });
  }
});

// Покупка предмета в транзакции
router.post("/shop/buy/:itemId", requireAuth, async (req, res) => {
  const { itemId } = req.params;
  const userId = req.session.userId;
  const client = await pool.connect();

  try {
    await client.query("begin");

    const itemRes = await client.query(
      "select id, title, price_gold from items where id = $1",
      [itemId]
    );
    if (!itemRes.rows.length) {
      await client.query("rollback");
      return res.status(404).json({ error: "Предмет не найден" });
    }
    const item = itemRes.rows[0];

    const alreadyRes = await client.query(
      "select 1 from user_inventory where user_id = $1 and item_id = $2",
      [userId, itemId]
    );
    if (alreadyRes.rows.length) {
      await client.query("rollback");
      return res.status(409).json({ error: "Предмет уже куплен" });
    }

    const updRes = await client.query(
      `update users
       set gold = gold - $1
       where id = $2 and gold >= $1
       returning gold`,
      [item.price_gold, userId]
    );
    if (!updRes.rows.length) {
      await client.query("rollback");
      return res.status(400).json({ error: "Недостаточно золота" });
    }

    await client.query(
      "insert into user_inventory (user_id, item_id) values ($1, $2)",
      [userId, itemId]
    );
    await client.query(
      `insert into gold_ledger (user_id, delta, reason)
       values ($1, $2, $3)`,
      [userId, -item.price_gold, `buy:${itemId}`]
    );

    await client.query("commit");
    return res.json({ ok: true, gold: updRes.rows[0].gold, itemId });
  } catch (e) {
    await client.query("rollback");
    console.error("buy error:", e);
    return res.status(500).json({ error: "Ошибка покупки" });
  } finally {
    client.release();
  }
});

// Надеть / снять предмет
router.post("/profile/equip", requireAuth, async (req, res) => {
  try {
    const category = String(req.body?.category || "");
    const itemId = req.body?.itemId ? String(req.body.itemId) : null;
    const allowedCategories = new Set(["name_font", "name_style", "avatar_frame", "avatar_effect"]);

    if (!allowedCategories.has(category)) {
      return res.status(400).json({ error: "Неверная категория" });
    }

    if (itemId) {
      const check = await query(
        `select i.id
         from user_inventory ui
         join items i on i.id = ui.item_id
         where ui.user_id = $1 and ui.item_id = $2 and i.category = $3`,
        [req.session.userId, itemId, category]
      );
      if (!check.rows.length) {
        return res.status(400).json({ error: "Предмет не куплен или не подходит по категории" });
      }
    }

    const r = await query(
      `update users
       set equipped = jsonb_set(coalesce(equipped, '{}'::jsonb), $1::text[], $2::jsonb, true)
       where id = $3
       returning equipped`,
      [`{${category}}`, JSON.stringify(itemId), req.session.userId]
    );

    return res.json({ ok: true, equipped: r.rows[0].equipped });
  } catch (e) {
    console.error("equip error:", e);
    return res.status(500).json({ error: "Ошибка экипировки" });
  }
});

module.exports = router;
