// ====== CORE ======
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { nanoid } = require("nanoid");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const sqlite3 = require("sqlite3").verbose();
const fs = require("fs");
const path = require("path");

const SECRET = "SUPER_SECRET_KEY_CHANGE_ME";
const PORT = process.env.PORT || 3000;

// ====== APP ======
const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Разрешаем CORS
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

app.use(express.json());
app.use(express.static("public"));

// ====== DB ======
const db = new sqlite3.Database("./db.sqlite", (err) => {
  if (err) {
    console.error('❌ Ошибка подключения к БД:', err);
  } else {
    console.log('✅ Подключено к базе данных');
  }
});

// Создаём таблицы при запуске
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT,
      password TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      score INTEGER DEFAULT 0,
      coins INTEGER DEFAULT 100,
      avatar TEXT DEFAULT '👤',
      title TEXT DEFAULT 'Новичок',
      border_color TEXT DEFAULT '#475569',
      background_color TEXT DEFAULT '#1f2937',
      badges TEXT DEFAULT '[]'
    )
  `, (err) => {
    if (err) {
      console.error('❌ Ошибка создания таблицы users:', err);
    } else {
      console.log('✅ Таблица users создана/проверена');
    }
  });

  db.run(`
  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    opponent_id INTEGER,
    game_name TEXT NOT NULL,
    score INTEGER DEFAULT 0,
    result TEXT, -- 'win', 'lose', 'draw'
    played_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )
`, (err) => {
  if (err) {
    console.error('❌ Ошибка создания таблицы games:', err);
  } else {
    console.log('✅ Таблица games создана/проверена');
  }
});

  // Таблица товаров магазина
  db.run(`
    CREATE TABLE IF NOT EXISTS shop_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      type TEXT NOT NULL, -- 'avatar', 'border', 'title', 'background'
      price INTEGER NOT NULL,
      rarity TEXT DEFAULT 'common', -- common, rare, epic, legendary
      data TEXT NOT NULL, -- JSON с данными (emoji, color, text, etc.)
      available BOOLEAN DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `, (err) => {
    if (err) {
      console.error('❌ Ошибка создания таблицы shop_items:', err);
    } else {
      console.log('✅ Таблица shop_items создана/проверена');
      populateShopItems();
    }
  });
  
  // Таблица инвентаря игроков
  db.run(`
    CREATE TABLE IF NOT EXISTS inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      item_id INTEGER NOT NULL,
      equipped BOOLEAN DEFAULT 0,
      purchased_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (item_id) REFERENCES shop_items(id),
      UNIQUE(user_id, item_id)
    )
  `, (err) => {
    if (err) {
      console.error('❌ Ошибка создания таблицы inventory:', err);
    } else {
      console.log('✅ Таблица inventory создана/проверена');
    }
  });
});

// Заполняем магазин товарами (85 предметов)
function populateShopItems() {
  // Проверяем, есть ли уже товары
  db.get("SELECT COUNT(*) as count FROM shop_items", (err, row) => {
    if (err || row.count > 0) {
      console.log('🛒 В магазине уже есть товары:', row.count);
      return;
    }
    
    console.log('🛒 Заполняем магазин товарами...');
    
    const allItems = [
      // АВАТАРЫ (20)
      { name: "Смайлик", description: "Классический смайлик", type: "avatar", price: 50, rarity: "common", data: '{"emoji": "😊"}' },
      { name: "Котик", description: "Милый котик", type: "avatar", price: 80, rarity: "common", data: '{"emoji": "🐱"}' },
      { name: "Пёсик", description: "Весёлый пёсик", type: "avatar", price: 80, rarity: "common", data: '{"emoji": "🐶"}' },
      { name: "Мишка", description: "Плюшевый мишка", type: "avatar", price: 100, rarity: "common", data: '{"emoji": "🧸"}' },
      { name: "Робот", description: "Робот будущего", type: "avatar", price: 120, rarity: "common", data: '{"emoji": "🤖"}' },
      { name: "Рыцарь", description: "Доблестный рыцарь", type: "avatar", price: 150, rarity: "rare", data: '{"emoji": "🛡️"}' },
      { name: "Волшебник", description: "Могучий волшебник", type: "avatar", price: 180, rarity: "rare", data: '{"emoji": "🧙"}' },
      { name: "Супергерой", description: "Спаситель мира", type: "avatar", price: 200, rarity: "rare", data: '{"emoji": "🦸"}' },
      { name: "Динозавр", description: "Древний ящер", type: "avatar", price: 220, rarity: "rare", data: '{"emoji": "🦖"}' },
      { name: "Единорог", description: "Волшебный единорог", type: "avatar", price: 250, rarity: "rare", data: '{"emoji": "🦄"}' },
      { name: "Король", description: "Королевская особа", type: "avatar", price: 300, rarity: "epic", data: '{"emoji": "👑"}' },
      { name: "Королева", description: "Королевская особа", type: "avatar", price: 300, rarity: "epic", data: '{"emoji": "👸"}' },
      { name: "Призрак", description: "Загадочный призрак", type: "avatar", price: 350, rarity: "epic", data: '{"emoji": "👻"}' },
      { name: "Инопланетянин", description: "Инопланетный гость", type: "avatar", price: 400, rarity: "epic", data: '{"emoji": "👽"}' },
      { name: "Зомби", description: "Ходячий мертвец", type: "avatar", price: 380, rarity: "epic", data: '{"emoji": "🧟"}' },
      { name: "Феникс", description: "Мифическая птица", type: "avatar", price: 500, rarity: "legendary", data: '{"emoji": "🔥"}' },
      { name: "Дракон", description: "Могучий дракон", type: "avatar", price: 600, rarity: "legendary", data: '{"emoji": "🐉"}' },
      { name: "Ангел", description: "Небесный посланник", type: "avatar", price: 550, rarity: "legendary", data: '{"emoji": "😇"}' },
      { name: "Демон", description: "Темный властелин", type: "avatar", price: 550, rarity: "legendary", data: '{"emoji": "😈"}' },
      { name: "Галактика", description: "Космический разум", type: "avatar", price: 700, rarity: "legendary", data: '{"emoji": "🌌"}' },
      
      // РАМКИ (20)
      { name: "Синяя рамка", description: "Простая синяя рамка", type: "border", price: 100, rarity: "common", data: '{"color": "linear-gradient(135deg, #3b82f6, #2563eb)"}' },
      { name: "Красная рамка", description: "Яркая красная рамка", type: "border", price: 100, rarity: "common", data: '{"color": "linear-gradient(135deg, #ef4444, #dc2626)"}' },
      { name: "Зеленая рамка", description: "Свежая зеленая рамка", type: "border", price: 100, rarity: "common", data: '{"color": "linear-gradient(135deg, #22c55e, #16a34a)"}' },
      { name: "Фиолетовая рамка", description: "Фиолетовая рамка", type: "border", price: 120, rarity: "common", data: '{"color": "linear-gradient(135deg, #8b5cf6, #7c3aed)"}' },
      { name: "Розовая рамка", description: "Нежная розовая рамка", type: "border", price: 120, rarity: "common", data: '{"color": "linear-gradient(135deg, #ec4899, #db2777)"}' },
      { name: "Закатная рамка", description: "Теплые тона заката", type: "border", price: 200, rarity: "rare", data: '{"color": "linear-gradient(135deg, #f59e0b, #ef4444)"}' },
      { name: "Океанская рамка", description: "Цвета океана", type: "border", price: 200, rarity: "rare", data: '{"color": "linear-gradient(135deg, #0ea5e9, #3b82f6)"}' },
      { name: "Лесная рамка", description: "Цвета леса", type: "border", price: 180, rarity: "rare", data: '{"color": "linear-gradient(135deg, #16a34a, #0d9488)"}' },
      { name: "Ледяная рамка", description: "Холодные тона льда", type: "border", price: 220, rarity: "rare", data: '{"color": "linear-gradient(135deg, #a5f3fc, #22d3ee)"}' },
      { name: "Песочная рамка", description: "Цвета пустыни", type: "border", price: 180, rarity: "rare", data: '{"color": "linear-gradient(135deg, #fbbf24, #d97706)"}' },
      { name: "Радужная рамка", description: "Все цвета радуги", type: "border", price: 350, rarity: "epic", data: '{"color": "linear-gradient(135deg, #ef4444, #f59e0b, #84cc16, #06b6d4, #8b5cf6)"}' },
      { name: "Неоновая рамка", description: "Яркая неоновая", type: "border", price: 400, rarity: "epic", data: '{"color": "linear-gradient(135deg, #00ffaa, #00ccff, #ff00ff)"}' },
      { name: "Космическая рамка", description: "Цвета космоса", type: "border", price: 380, rarity: "epic", data: '{"color": "linear-gradient(135deg, #6366f1, #8b5cf6, #ec4899)"}' },
      { name: "Золотая рамка", description: "Роскошная золотая", type: "border", price: 450, rarity: "epic", data: '{"color": "linear-gradient(135deg, #fbbf24, #f59e0b, #d97706)"}' },
      { name: "Серебряная рамка", description: "Элегантная серебряная", type: "border", price: 420, rarity: "epic", data: '{"color": "linear-gradient(135deg, #d4d4d8, #a1a1aa, #71717a)"}' },
      { name: "Галактическая рамка", description: "Глубокий космос", type: "border", price: 600, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #1e1b4b, #312e81, #4f46e5, #7c3aed)"}' },
      { name: "Вулканическая рамка", description: "Раскаленная лава", type: "border", price: 550, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #450a0a, #7f1d1d, #dc2626, #f97316)"}' },
      { name: "Морская глубина", description: "Цвета океанской глубины", type: "border", price: 580, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #164e63, #155e75, #0e7490, #06b6d4)"}' },
      { name: "Магическая рамка", description: "Волшебные переливы", type: "border", price: 650, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #5b21b6, #7c3aed, #a78bfa, #c4b5fd)"}' },
      { name: "Огненная рамка", description: "Пылающий огонь", type: "border", price: 620, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #7c2d12, #ea580c, #f59e0b, #fbbf24)"}' },
      
      // ТИТУЛЫ (20)
      { name: "Новичок", description: "Начинающий игрок", type: "title", price: 50, rarity: "common", data: '{"text": "Новичок 👶"}' },
      { name: "Игрок", description: "Опытный игрок", type: "title", price: 80, rarity: "common", data: '{"text": "Игрок 🎮"}' },
      { name: "Знаток", description: "Знает много ответов", type: "title", price: 100, rarity: "common", data: '{"text": "Знаток 🧠"}' },
      { name: "Шутник", description: "Мастер шуток", type: "title", price: 120, rarity: "common", data: '{"text": "Шутник 🤡"}' },
      { name: "Мечтатель", description: "Творческий игрок", type: "title", price: 100, rarity: "common", data: '{"text": "Мечтатель 💭"}' },
      { name: "Стратег", description: "Мастер стратегии", type: "title", price: 200, rarity: "rare", data: '{"text": "Стратег ♟️"}' },
      { name: "Аналитик", description: "Глубокий анализ", type: "title", price: 180, rarity: "rare", data: '{"text": "Аналитик 📊"}' },
      { name: "Эрудит", description: "Обширные знания", type: "title", price: 220, rarity: "rare", data: '{"text": "Эрудит 📚"}' },
      { name: "Скорострел", description: "Быстрые ответы", type: "title", price: 250, rarity: "rare", data: '{"text": "Скорострел ⚡"}' },
      { name: "Везунчик", description: "Удача на стороне", type: "title", price: 200, rarity: "rare", data: '{"text": "Везунчик 🍀"}' },
      { name: "Чемпион", description: "Победитель турниров", type: "title", price: 350, rarity: "epic", data: '{"text": "Чемпион 🥇"}' },
      { name: "Мастер", description: "Мастер игры", type: "title", price: 400, rarity: "epic", data: '{"text": "Мастер 🎯"}' },
      { name: "Легенда", description: "Легендарный статус", type: "title", price: 450, rarity: "epic", data: '{"text": "Легенда ⭐"}' },
      { name: "Гуру", description: "Превосходный игрок", type: "title", price: 380, rarity: "epic", data: '{"text": "Гуру 🧘"}' },
      { name: "Ветеран", description: "Опытный ветеран", type: "title", price: 420, rarity: "epic", data: '{"text": "Ветеран 🎖️"}' },
      { name: "Император", description: "Верховный правитель", type: "title", price: 600, rarity: "legendary", data: '{"text": "Император 👑"}' },
      { name: "Бог игры", description: "Божественный уровень", type: "title", price: 700, rarity: "legendary", data: '{"text": "Бог игры 😇"}' },
      { name: "Непобедимый", description: "Никогда не проигрывает", type: "title", price: 650, rarity: "legendary", data: '{"text": "Непобедимый 💪"}' },
      { name: "Провидец", description: "Видит будущее", type: "title", price: 680, rarity: "legendary", data: '{"text": "Провидец 🔮"}' },
      { name: "Титан", description: "Могучий титан", type: "title", price: 620, rarity: "legendary", data: '{"text": "Титан 🏔️"}' },
      
      // ФОНЫ (25)
      { name: "Синий фон", description: "Спокойный синий фон", type: "background", price: 150, rarity: "common", data: '{"color": "linear-gradient(135deg, #1e3a8a, #1e40af)"}' },
      { name: "Красный фон", description: "Энергичный красный фон", type: "background", price: 150, rarity: "common", data: '{"color": "linear-gradient(135deg, #7f1d1d, #991b1b)"}' },
      { name: "Зеленый фон", description: "Свежий зеленый фон", type: "background", price: 150, rarity: "common", data: '{"color": "linear-gradient(135deg, #14532d, #166534)"}' },
      { name: "Фиолетовый фон", description: "Мистический фиолетовый", type: "background", price: 180, rarity: "common", data: '{"color": "linear-gradient(135deg, #4c1d95, #5b21b6)"}' },
      { name: "Серый фон", description: "Минималистичный серый", type: "background", price: 120, rarity: "common", data: '{"color": "linear-gradient(135deg, #374151, #4b5563)"}' },
      { name: "Закат", description: "Красивый закат", type: "background", price: 250, rarity: "rare", data: '{"color": "linear-gradient(135deg, #f59e0b, #ea580c, #dc2626)"}' },
      { name: "Океан", description: "Морская гладь", type: "background", price: 280, rarity: "rare", data: '{"color": "linear-gradient(135deg, #0ea5e9, #1d4ed8, #1e3a8a)"}' },
      { name: "Лес", description: "Зеленый лес", type: "background", price: 220, rarity: "rare", data: '{"color": "linear-gradient(135deg, #16a34a, #15803d, #166534)"}' },
      { name: "Пустыня", description: "Жаркая пустыня", type: "background", price: 230, rarity: "rare", data: '{"color": "linear-gradient(135deg, #fbbf24, #d97706, #92400e)"}' },
      { name: "Ночь", description: "Звездная ночь", type: "background", price: 300, rarity: "rare", data: '{"color": "linear-gradient(135deg, #1e1b4b, #312e81, #4338ca)"}' },
      { name: "Галактика", description: "Бескрайний космос", type: "background", price: 400, rarity: "epic", data: '{"color": "linear-gradient(135deg, #000000, #1e1b4b, #312e81, #4f46e5)"}' },
      { name: "Вулкан", description: "Извергающийся вулкан", type: "background", price: 420, rarity: "epic", data: '{"color": "linear-gradient(135deg, #450a0a, #7f1d1d, #b91c1c, #f97316)"}' },
      { name: "Северное сияние", description: "Магические огни", type: "background", price: 450, rarity: "epic", data: '{"color": "linear-gradient(135deg, #065f46, #047857, #0d9488, #06b6d4)"}' },
      { name: "Радуга", description: "Разноцветная радуга", type: "background", price: 380, rarity: "epic", data: '{"color": "linear-gradient(135deg, #ef4444, #f59e0b, #84cc16, #06b6d4, #8b5cf6)"}' },
      { name: "Золотой закат", description: "Роскошный закат", type: "background", price: 500, rarity: "epic", data: '{"color": "linear-gradient(135deg, #fbbf24, #f59e0b, #ea580c, #dc2626)"}' },
      { name: "Черная дыра", description: "Бездонная пустота", type: "background", price: 700, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #000000, #0f172a, #1e293b)"}' },
      { name: "Белая дыра", description: "Ослепительный свет", type: "background", price: 680, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #ffffff, #f8fafc, #e2e8f0)"}' },
      { name: "Кристальная пещера", description: "Сияющие кристаллы", type: "background", price: 750, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #a5f3fc, #22d3ee, #06b6d4, #0891b2)"}' },
      { name: "Лава лампа", description: "Плавные переливы", type: "background", price: 720, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #dc2626, #ea580c, #f59e0b, #84cc16, #06b6d4)"}' },
      { name: "Млечный путь", description: "Наша галактика", type: "background", price: 800, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #1e1b4b, #312e81, #4f46e5, #7c3aed, #a78bfa)"}' },
      { name: "Небо", description: "Голубое небо", type: "background", price: 200, rarity: "common", data: '{"color": "linear-gradient(135deg, #38bdf8, #0ea5e9)"}' },
      { name: "Золото", description: "Богатый золотой", type: "background", price: 600, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #fbbf24, #f59e0b, #d97706)"}' },
      { name: "Серебро", description: "Элегантный серебряный", type: "background", price: 550, rarity: "epic", data: '{"color": "linear-gradient(135deg, #d4d4d8, #a1a1aa, #71717a)"}' },
      { name: "Рубин", description: "Богатый красный", type: "background", price: 650, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #dc2626, #b91c1c, #991b1b)"}' },
      { name: "Изумруд", description: "Глубокий зеленый", type: "background", price: 630, rarity: "legendary", data: '{"color": "linear-gradient(135deg, #10b981, #059669, #047857)"}' }
    ];
    
    // Вставляем товары в базу
    const stmt = db.prepare("INSERT INTO shop_items (name, description, type, price, rarity, data) VALUES (?, ?, ?, ?, ?, ?)");
    
    allItems.forEach(item => {
      stmt.run(item.name, item.description, item.type, item.price, item.rarity, item.data);
    });
    
    stmt.finalize();
    console.log(`✅ Добавлено ${allItems.length} товаров в магазин!`);
    console.log(`📊 Распределение:`);
    console.log(`   👤 Аватары: ${allItems.filter(i => i.type === 'avatar').length}`);
    console.log(`   🖼️ Рамки: ${allItems.filter(i => i.type === 'border').length}`);
    console.log(`   🏷️ Титулы: ${allItems.filter(i => i.type === 'title').length}`);
    console.log(`   🌄 Фоны: ${allItems.filter(i => i.type === 'background').length}`);
  });
}

// ====== AUTH API ======
// Регистрация
app.post("/api/register", async (req, res) => {
  try {
    const { username, password, email } = req.body;
    
    console.log('📝 Регистрация запроса:', { username, email });
    
    // Валидация
    if (!username || !password) {
      return res.status(400).json({ error: 'Имя пользователя и пароль обязательны' });
    }
    
    if (username.length < 3) {
      return res.status(400).json({ error: 'Имя пользователя должно быть минимум 3 символа' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Пароль должен быть минимум 6 символов' });
    }
    
    // Проверяем существование пользователя
    db.get("SELECT id FROM users WHERE username = ?", [username], async (err, row) => {
      if (err) {
        console.error('❌ Ошибка БД:', err);
        return res.status(500).json({ error: 'Ошибка сервера' });
      }
      
      if (row) {
        return res.status(400).json({ error: 'Имя пользователя уже занято' });
      }
      
      // Хешируем пароль
      const hash = await bcrypt.hash(password, 10);
      
      // Создаём пользователя
      db.run(
        "INSERT INTO users (username, email, password, coins) VALUES (?, ?, ?, ?)",
        [username, email || null, hash, 100],
        function (err) {
          if (err) {
            console.error('❌ Ошибка создания пользователя:', err);
            return res.status(400).json({ error: 'Ошибка при создании пользователя' });
          }
          
          const userId = this.lastID;
          console.log('✅ Пользователь создан, ID:', userId);
          
          // Генерируем токен
          const token = jwt.sign({ id: userId, username }, SECRET, { expiresIn: '30d' });
          
          res.json({ 
            success: true,
            token,
            user: {
              id: userId,
              username,
              email: email || '',
              coins: 100,
              avatar: '👤',
              title: 'Новичок'
            }
          });
        }
      );
    });
  } catch (error) {
    console.error('❌ Ошибка в /api/register:', error);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  }
});

// Вход
app.post("/api/login", (req, res) => {
  try {
    const { username, password } = req.body;
    
    console.log('🔐 Вход запроса:', { username });
    
    if (!username || !password) {
      return res.status(400).json({ error: 'Имя пользователя и пароль обязательны' });
    }
    
    db.get("SELECT * FROM users WHERE username = ?", [username], async (err, user) => {
      if (err) {
        console.error('❌ Ошибка БД:', err);
        return res.status(500).json({ error: 'Ошибка сервера' });
      }
      
      if (!user) {
        return res.status(401).json({ error: 'Неверное имя пользователя или пароль' });
      }
      
      // Проверяем пароль
      const validPassword = await bcrypt.compare(password, user.password);
      if (!validPassword) {
        return res.status(401).json({ error: 'Неверное имя пользователя или пароль' });
      }
      
      // Генерируем токен
      const token = jwt.sign({ id: user.id, username: user.username }, SECRET, { expiresIn: '30d' });
      
      res.json({
        success: true,
        token,
        user: {
          id: user.id,
          username: user.username,
          email: user.email || '',
          coins: user.coins,
          avatar: user.avatar,
          title: user.title,
          score: user.score
        }
      });
    });
  } catch (error) {
    console.error('❌ Ошибка в /api/login:', error);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  }
});

// Проверка токена
function authHttp(req, res, next) {
  const header = req.headers.authorization;
  if (!header) return res.status(401).json({ error: 'Требуется авторизация' });

  const token = header.split(" ")[1];
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Неверный или истёкший токен' });
  }
}

// Профиль
app.get("/api/profile", authHttp, (req, res) => {
  db.get(
    "SELECT id, username, email, score, coins, avatar, title, border_color, background_color, badges FROM users WHERE id = ?",
    [req.user.id],
    (err, user) => {
      if (err) {
        console.error('❌ Ошибка БД:', err);
        return res.status(500).json({ error: 'Ошибка сервера' });
      }
      
      if (!user) {
        return res.status(404).json({ error: 'Пользователь не найден' });
      }
      
      res.json({
        success: true,
        user: {
          ...user,
          badges: JSON.parse(user.badges || '[]')
        }
      });
    }
  );
});

// Проверка токена
app.get("/api/verify", authHttp, (req, res) => {
  db.get(
    "SELECT id, username, email, coins, avatar, title FROM users WHERE id = ?",
    [req.user.id],
    (err, user) => {
      if (err || !user) {
        return res.status(401).json({ error: 'Пользователь не найден' });
      }
      
      res.json({
        success: true,
        user
      });
    }
  );
});

// Тестовый маршрут
app.get("/api/test", (req, res) => {
  res.json({ 
    message: 'API работает! ✅',
    status: 'ok',
    timestamp: new Date().toISOString(),
    endpoints: {
      register: 'POST /api/register',
      login: 'POST /api/login',
      profile: 'GET /api/profile',
      verify: 'GET /api/verify',
      shop: 'GET /api/shop/items',
      buy: 'POST /api/shop/buy',
      inventory: 'GET /api/shop/inventory'
    }
  });
});

// ====== SHOP API ======

// Получить все товары магазина
app.get("/api/shop/items", authHttp, (req, res) => {
  db.all(`
    SELECT s.*, 
      CASE WHEN i.id IS NOT NULL THEN 1 ELSE 0 END as owned,
      CASE WHEN i.equipped = 1 THEN 1 ELSE 0 END as equipped
    FROM shop_items s
    LEFT JOIN inventory i ON s.id = i.item_id AND i.user_id = ?
    WHERE s.available = 1
    ORDER BY 
      CASE s.rarity 
        WHEN 'legendary' THEN 1
        WHEN 'epic' THEN 2
        WHEN 'rare' THEN 3
        ELSE 4
      END,
      s.price
  `, [req.user.id], (err, items) => {
    if (err) {
      console.error('❌ Ошибка получения товаров:', err);
      return res.status(500).json({ error: 'Ошибка сервера' });
    }
    
    res.json({
      success: true,
      items: items.map(item => ({
        ...item,
        data: JSON.parse(item.data)
      }))
    });
  });
});

// Купить товар
app.post("/api/shop/buy", authHttp, (req, res) => {
  const { itemId } = req.body;
  
  if (!itemId) {
    return res.status(400).json({ error: 'ID товара обязателен' });
  }
  
  // Начинаем транзакцию
  db.run("BEGIN TRANSACTION", (err) => {
    if (err) {
      console.error('❌ Ошибка начала транзакции:', err);
      return res.status(500).json({ error: 'Ошибка сервера' });
    }
    
    // Получаем данные о товаре и пользователе
    db.get("SELECT * FROM shop_items WHERE id = ?", [itemId], (err, item) => {
      if (err || !item) {
        db.run("ROLLBACK");
        return res.status(404).json({ error: 'Товар не найден' });
      }
      
      if (!item.available) {
        db.run("ROLLBACK");
        return res.status(400).json({ error: 'Товар недоступен' });
      }
      
      // Проверяем баланс пользователя
      db.get("SELECT coins FROM users WHERE id = ?", [req.user.id], (err, user) => {
        if (err || !user) {
          db.run("ROLLBACK");
          return res.status(500).json({ error: 'Ошибка сервера' });
        }
        
        if (user.coins < item.price) {
          db.run("ROLLBACK");
          return res.status(400).json({ error: 'Недостаточно монет' });
        }
        
        // Проверяем, есть ли уже этот товар
        db.get("SELECT id FROM inventory WHERE user_id = ? AND item_id = ?", 
          [req.user.id, itemId], (err, existing) => {
          if (err) {
            db.run("ROLLBACK");
            return res.status(500).json({ error: 'Ошибка сервера' });
          }
          
          if (existing) {
            db.run("ROLLBACK");
            return res.status(400).json({ error: 'Товар уже куплен' });
          }
          
          // Списание монет
          db.run("UPDATE users SET coins = coins - ? WHERE id = ?", 
            [item.price, req.user.id], (err) => {
            if (err) {
              db.run("ROLLBACK");
              return res.status(500).json({ error: 'Ошибка списания' });
            }
            
            // Добавление в инвентарь
            db.run("INSERT INTO inventory (user_id, item_id) VALUES (?, ?)", 
              [req.user.id, itemId], (err) => {
              if (err) {
                db.run("ROLLBACK");
                return res.status(500).json({ error: 'Ошибка добавления в инвентарь' });
              }
              
              // Если это первый товар такого типа, надеваем его
              db.get(`SELECT COUNT(*) as count FROM inventory i 
                     JOIN shop_items s ON i.item_id = s.id 
                     WHERE i.user_id = ? AND s.type = ?`, 
                [req.user.id, item.type], (err, row) => {
                if (err || row.count === 1) {
                  // Это первый товар такого типа - надеваем
                  db.run("UPDATE inventory SET equipped = 1 WHERE rowid = last_insert_rowid()", (err) => {
                    if (err) {
                      console.error('❌ Ошибка экипировки:', err);
                    }
                    
                    // Обновляем профиль пользователя
                    updateUserProfile(req.user.id, item);
                    
                    db.run("COMMIT", (err) => {
                      if (err) {
                        console.error('❌ Ошибка коммита:', err);
                        return res.status(500).json({ error: 'Ошибка завершения покупки' });
                      }
                      
                      res.json({
                        success: true,
                        message: 'Товар успешно куплен и экипирован!',
                        newBalance: user.coins - item.price,
                        equipped: true
                      });
                    });
                  });
                } else {
                  db.run("COMMIT", (err) => {
                    if (err) {
                      console.error('❌ Ошибка коммита:', err);
                      return res.status(500).json({ error: 'Ошибка завершения покупки' });
                    }
                    
                    res.json({
                      success: true,
                      message: 'Товар успешно куплен!',
                      newBalance: user.coins - item.price,
                      equipped: false
                    });
                  });
                }
              });
            });
          });
        });
      });
    });
  });
});

// Экипировать товар
app.post("/api/shop/equip", authHttp, (req, res) => {
  const { inventoryId } = req.body;
  
  if (!inventoryId) {
    return res.status(400).json({ error: 'ID инвентаря обязателен' });
  }
  
  // Получаем данные о предмете
  db.get(`SELECT i.*, s.type, s.data 
          FROM inventory i 
          JOIN shop_items s ON i.item_id = s.id 
          WHERE i.id = ? AND i.user_id = ?`, 
    [inventoryId, req.user.id], (err, item) => {
    if (err || !item) {
      return res.status(404).json({ error: 'Предмет не найден' });
    }
    
    // Снимаем все предметы этого типа
    db.run(`UPDATE inventory SET equipped = 0 
            WHERE user_id = ? AND id IN (
              SELECT i.id FROM inventory i 
              JOIN shop_items s ON i.item_id = s.id 
              WHERE i.user_id = ? AND s.type = ?
            )`, 
      [req.user.id, req.user.id, item.type], (err) => {
      if (err) {
        console.error('❌ Ошибка снятия предметов:', err);
        return res.status(500).json({ error: 'Ошибка сервера' });
      }
      
      // Надеваем выбранный
      db.run("UPDATE inventory SET equipped = 1 WHERE id = ?", [inventoryId], (err) => {
        if (err) {
          console.error('❌ Ошибка экипировки:', err);
          return res.status(500).json({ error: 'Ошибка сервера' });
        }
        
        // Обновляем профиль пользователя
        const itemData = JSON.parse(item.data);
        updateUserProfile(req.user.id, { type: item.type, data: itemData });
        
        res.json({
          success: true,
          message: 'Предмет экипирован!'
        });
      });
    });
  });
});

// Получить инвентарь пользователя
app.get("/api/shop/inventory", authHttp, (req, res) => {
  db.all(`SELECT i.*, s.name, s.description, s.type, s.rarity, s.data
          FROM inventory i
          JOIN shop_items s ON i.item_id = s.id
          WHERE i.user_id = ?
          ORDER BY i.purchased_at DESC`, 
    [req.user.id], (err, items) => {
    if (err) {
      console.error('❌ Ошибка получения инвентаря:', err);
      return res.status(500).json({ error: 'Ошибка сервера' });
    }
    
    res.json({
      success: true,
      items: items.map(item => ({
        ...item,
        data: JSON.parse(item.data)
      }))
    });
  });
});

// Вспомогательная функция для обновления профиля
function updateUserProfile(userId, item) {
  const itemData = typeof item.data === 'string' ? JSON.parse(item.data) : item.data;
  
  let updateField, updateValue;
  
  switch(item.type) {
    case 'avatar':
      updateField = 'avatar';
      updateValue = itemData.emoji || '👤';
      break;
    case 'border':
      updateField = 'border_color';
      updateValue = itemData.color || '#475569';
      break;
    case 'title':
      updateField = 'title';
      updateValue = itemData.text || 'Новичок';
      break;
    case 'background':
      updateField = 'background_color';
      updateValue = itemData.color || '#1f2937';
      break;
    default:
      return;
  }
  
  db.run(`UPDATE users SET ${updateField} = ? WHERE id = ?`, 
    [updateValue, userId], (err) => {
    if (err) {
      console.error(`❌ Ошибка обновления ${updateField}:`, err);
    }
  });
}

// ====== PROFILE API (НОВЫЕ МАРШРУТЫ) ======

// API: Получить профиль пользователя с инвентарем (для страницы профиля)
app.get("/api/profile-data", (req, res) => {
  const token = req.headers.authorization?.split(' ')[1] || req.query.token;
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Требуется авторизация' 
    });
  }
  
  try {
    const decoded = jwt.verify(token, SECRET);
    const userId = decoded.id;
    
    console.log(`📊 Запрос профиля для пользователя ID: ${userId}`);
    
    // 1. Получаем данные пользователя (упрощенная версия без games)
    const userQuery = `
      SELECT 
        id, username, email, coins, 
        COALESCE(score, 0) as total_score,
        avatar, title, border_color, background_color,
        0 as games_played,
        0 as wins,
        1 as rating
      FROM users 
      WHERE id = ?
    `;
    
    db.get(userQuery, [userId], (err, user) => {
      if (err) {
        console.error('❌ Ошибка получения пользователя:', err);
        return res.status(500).json({ 
          success: false, 
          error: 'Внутренняя ошибка сервера' 
        });
      }
      
      if (!user) {
        console.error('Пользователь не найден:', userId);
        return res.status(404).json({ 
          success: false, 
          error: 'Пользователь не найден' 
        });
      }
      
      console.log('👤 Найден пользователь:', user.username);
      
      // 2. Получаем надетые предметы
      const equippedQuery = `
        SELECT si.*, i.equipped
        FROM inventory i
        JOIN shop_items si ON i.item_id = si.id
        WHERE i.user_id = ? AND i.equipped = 1
      `;
      
      db.all(equippedQuery, [userId], (err, equippedItems) => {
        if (err) {
          console.error('❌ Ошибка получения надетых предметов:', err);
          return res.status(500).json({ 
            success: false, 
            error: 'Внутренняя ошибка сервера' 
          });
        }
        
        // Группируем предметы по типам
        const equipped = {};
        equippedItems.forEach(item => {
          try {
            item.data = JSON.parse(item.data || '{}');
            equipped[item.type] = item;
          } catch (e) {
            console.error('Ошибка парсинга данных предмета:', e);
            item.data = {};
            equipped[item.type] = item;
          }
        });
        
        console.log('🎯 Надетые предметы:', Object.keys(equipped));
        
        // 3. Получаем весь инвентарь
        const inventoryQuery = `
          SELECT si.*, i.equipped, i.purchased_at
          FROM inventory i
          JOIN shop_items si ON i.item_id = si.id
          WHERE i.user_id = ?
          ORDER BY i.equipped DESC, si.type, si.name
        `;
        
        db.all(inventoryQuery, [userId], (err, inventory) => {
          if (err) {
            console.error('❌ Ошибка получения инвентаря:', err);
            return res.status(500).json({ 
              success: false, 
              error: 'Внутренняя ошибка сервера' 
            });
          }
          
          console.log(`📦 Получено ${inventory.length} предметов в инвентаре`);
          
          // Парсим данные предметов
          inventory.forEach(item => {
            try {
              item.data = JSON.parse(item.data || '{}');
            } catch (e) {
              item.data = {};
            }
          });
          
          // 4. Отправляем ответ
          res.json({
            success: true,
            user,
            equippedItems: equipped,
            inventory
          });
        });
      });
    });
    
  } catch (error) {
    console.error('❌ Ошибка верификации токена:', error);
    return res.status(401).json({ 
      success: false, 
      error: 'Неверный или истёкший токен' 
    });
  }
});

// API: Надеть предмет (упрощенная версия для профиля)
app.post("/api/equip-item", express.json(), (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Требуется авторизация' 
    });
  }
  
  try {
    const decoded = jwt.verify(token, SECRET);
    const userId = decoded.id;
    const { itemId } = req.body;
    
    if (!itemId) {
      return res.status(400).json({ 
        success: false, 
        error: 'ID предмета не указан' 
      });
    }
    
    console.log(`🎮 Надевание предмета ${itemId} для пользователя ${userId}`);
    
    // Начинаем транзакцию
    db.run('BEGIN TRANSACTION', (err) => {
      if (err) {
        return res.status(500).json({ 
          success: false, 
          error: 'Ошибка базы данных' 
        });
      }
      
      // 1. Получаем информацию о предмете
      db.get('SELECT id, type, data FROM shop_items WHERE id = ?', [itemId], (err, item) => {
        if (err) {
          db.run('ROLLBACK');
          console.error('❌ Ошибка получения предмета:', err);
          return res.status(500).json({ 
            success: false, 
            error: 'Ошибка базы данных' 
          });
        }
        
        if (!item) {
          db.run('ROLLBACK');
          return res.status(404).json({ 
            success: false, 
            error: 'Предмет не найден в магазине' 
          });
        }
        
        // 2. Проверяем, есть ли предмет у пользователя
        db.get('SELECT id FROM inventory WHERE user_id = ? AND item_id = ?', 
          [userId, itemId], (err, hasItem) => {
          if (err) {
            db.run('ROLLBACK');
            console.error('❌ Ошибка проверки инвентаря:', err);
            return res.status(500).json({ 
              success: false, 
              error: 'Ошибка базы данных' 
            });
          }
          
          if (!hasItem) {
            db.run('ROLLBACK');
            return res.status(400).json({ 
              success: false, 
              error: 'У вас нет этого предмета' 
            });
          }
          
          // 3. Снимаем все предметы того же типа
          const unequipQuery = `
            UPDATE inventory 
            SET equipped = 0 
            WHERE user_id = ? 
            AND item_id IN (
              SELECT id FROM shop_items WHERE type = ?
            )
          `;
          
          db.run(unequipQuery, [userId, item.type], function(err) {
            if (err) {
              db.run('ROLLBACK');
              console.error('❌ Ошибка снятия предметов:', err);
              return res.status(500).json({ 
                success: false, 
                error: 'Ошибка снятия предметов' 
              });
            }
            
            console.log(`👕 Снято ${this.changes} предметов типа ${item.type}`);
            
            // 4. Надеваем выбранный предмет
            db.run('UPDATE inventory SET equipped = 1 WHERE user_id = ? AND item_id = ?', 
              [userId, itemId], function(err) {
              if (err) {
                db.run('ROLLBACK');
                console.error('❌ Ошибка надевания предмета:', err);
                return res.status(500).json({ 
                  success: false, 
                  error: 'Ошибка надевания предмета' 
                });
              }
              
              console.log(`✅ Предмет ${itemId} надет`);
              
              // 5. Обновляем пользователя в таблице users
              try {
                const data = item.data ? JSON.parse(item.data) : {};
                let updateField = '';
                let updateValue = '';
                
                switch(item.type) {
                  case 'avatar':
                    updateField = 'avatar';
                    updateValue = data.emoji || '👤';
                    break;
                  case 'title':
                    updateField = 'title';
                    updateValue = data.text || data.title || 'Новичок';
                    break;
                  case 'border':
                    updateField = 'border_color';
                    updateValue = data.color || '#475569';
                    break;
                  case 'background':
                    updateField = 'background_color';
                    updateValue = data.color || '#1f2937';
                    break;
                }
                
                if (updateField) {
                  const updateQuery = `UPDATE users SET ${updateField} = ? WHERE id = ?`;
                  db.run(updateQuery, [updateValue, userId], (err) => {
                    if (err) {
                      db.run('ROLLBACK');
                      console.error(`❌ Ошибка обновления ${updateField}:`, err);
                      return res.status(500).json({ 
                        success: false, 
                        error: 'Ошибка обновления профиля' 
                      });
                    }
                    
                    console.log(`🔄 Обновлено поле ${updateField} пользователя: ${updateValue}`);
                    db.run('COMMIT', (err) => {
                      if (err) {
                        console.error('❌ Ошибка коммита:', err);
                        return res.status(500).json({ 
                          success: false, 
                          error: 'Ошибка завершения операции' 
                        });
                      }
                      
                      res.json({ 
                        success: true, 
                        message: 'Предмет успешно надет',
                        updatedField: updateField,
                        value: updateValue
                      });
                    });
                  });
                } else {
                  db.run('COMMIT', (err) => {
                    if (err) {
                      console.error('❌ Ошибка коммита:', err);
                      return res.status(500).json({ 
                        success: false, 
                        error: 'Ошибка завершения операции' 
                      });
                    }
                    
                    res.json({ 
                      success: true, 
                      message: 'Предмет успешно надет'
                    });
                  });
                }
              } catch (parseErr) {
                db.run('ROLLBACK');
                console.error('❌ Ошибка парсинга данных предмета:', parseErr);
                res.status(500).json({ 
                  success: false, 
                  error: 'Ошибка обработки данных предмета' 
                });
              }
            });
          });
        });
      });
    });
    
  } catch (error) {
    console.error('❌ Ошибка верификации токена:', error);
    return res.status(401).json({ 
      success: false, 
      error: 'Неверный или истёкший токен' 
    });
  }
});

// API: Снять предмет
app.post("/api/unequip-item", express.json(), (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Требуется авторизация' 
    });
  }
  
  try {
    const decoded = jwt.verify(token, SECRET);
    const userId = decoded.id;
    const { itemId } = req.body;
    
    if (!itemId) {
      return res.status(400).json({ 
        success: false, 
        error: 'ID предмета не указан' 
      });
    }
    
    console.log(`👕 Снятие предмета ${itemId} для пользователя ${userId}`);
    
    // 1. Получаем тип предмета
    db.get('SELECT type FROM shop_items WHERE id = ?', [itemId], (err, item) => {
      if (err) {
        console.error('❌ Ошибка получения типа предмета:', err);
        return res.status(500).json({ 
          success: false, 
          error: 'Ошибка базы данных' 
        });
      }
      
      if (!item) {
        return res.status(404).json({ 
          success: false, 
          error: 'Предмет не найден' 
        });
      }
      
      // 2. Снимаем предмет
      db.run('UPDATE inventory SET equipped = 0 WHERE user_id = ? AND item_id = ?', 
        [userId, itemId], function(err) {
        if (err) {
          console.error('❌ Ошибка снятия предмета:', err);
          return res.status(500).json({ 
            success: false, 
            error: 'Ошибка снятия предмета' 
          });
        }
        
        if (this.changes === 0) {
          return res.status(400).json({ 
            success: false, 
            error: 'Предмет не был надет' 
          });
        }
        
        console.log(`✅ Предмет ${itemId} снят`);
        
        // 3. Сбрасываем значение по умолчанию в таблице users
        let updateField = '';
        let defaultValue = '';
        
        switch(item.type) {
          case 'avatar':
            updateField = 'avatar';
            defaultValue = '👤';
            break;
          case 'title':
            updateField = 'title';
            defaultValue = 'Новичок';
            break;
          case 'border':
            updateField = 'border_color';
            defaultValue = '#475569';
            break;
          case 'background':
            updateField = 'background_color';
            defaultValue = '#1f2937';
            break;
        }
        
        if (updateField) {
          const updateQuery = `UPDATE users SET ${updateField} = ? WHERE id = ?`;
          db.run(updateQuery, [defaultValue, userId], (err) => {
            if (err) {
              console.error(`❌ Ошибка сброса ${updateField}:`, err);
              return res.status(500).json({ 
                success: false, 
                error: 'Ошибка обновления профиля' 
              });
            }
            
            console.log(`🔄 Сброшено поле ${updateField} на значение по умолчанию`);
            res.json({ 
              success: true, 
              message: 'Предмет успешно снят',
              resetField: updateField
            });
          });
        } else {
          res.json({ 
            success: true, 
            message: 'Предмет успешно снят'
          });
        }
      });
    });
    
  } catch (error) {
    console.error('❌ Ошибка верификации токена:', error);
    return res.status(401).json({ 
      success: false, 
      error: 'Неверный или истёкший токен' 
    });
  }
});

// API: Проверка авторизации
app.get("/api/check-auth", (req, res) => {
  const token = req.headers.authorization?.split(' ')[1] || req.query.token;
  
  if (!token) {
    return res.status(401).json({ 
      authenticated: false,
      error: 'Токен не предоставлен' 
    });
  }
  
  try {
    const decoded = jwt.verify(token, SECRET);
    
    // Проверяем, существует ли пользователь
    db.get('SELECT id, username FROM users WHERE id = ?', [decoded.id], (err, user) => {
      if (err || !user) {
        return res.status(401).json({ 
          authenticated: false,
          error: 'Пользователь не найден' 
        });
      }
      
      res.json({ 
        authenticated: true,
        userId: user.id,
        username: user.username
      });
    });
    
  } catch (error) {
    console.error('❌ Ошибка верификации токена:', error);
    return res.status(401).json({ 
      authenticated: false,
      error: 'Неверный или истёкший токен' 
    });
  }
});

// API: Выход из системы (просто валидируем токен)
app.post("/api/logout", (req, res) => {
  // В JWT системе нет состояния на сервере, просто подтверждаем
  res.json({ 
    success: true, 
    message: 'Вы успешно вышли' 
  });
});

// API: Получить инвентарь пользователя
app.get("/api/user-inventory", (req, res) => {
  const token = req.headers.authorization?.split(' ')[1] || req.query.token;
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Требуется авторизация' 
    });
  }
  
  try {
    const decoded = jwt.verify(token, SECRET);
    const userId = decoded.id;
    
    db.all(`
      SELECT si.*, i.equipped, i.purchased_at
      FROM inventory i
      JOIN shop_items si ON i.item_id = si.id
      WHERE i.user_id = ?
      ORDER BY i.equipped DESC, si.type, si.name
    `, [userId], (err, items) => {
      if (err) {
        console.error('❌ Ошибка получения инвентаря:', err);
        return res.status(500).json({ 
          success: false, 
          error: 'Внутренняя ошибка сервера' 
        });
      }
      
      // Парсим данные предметов
      items.forEach(item => {
        try {
          item.data = JSON.parse(item.data || '{}');
        } catch (e) {
          item.data = {};
        }
      });
      
      res.json({ 
        success: true, 
        inventory: items 
      });
    });
    
  } catch (error) {
    console.error('❌ Ошибка верификации токена:', error);
    return res.status(401).json({ 
      success: false, 
      error: 'Неверный или истёкший токен' 
    });
  }
});

// API: Обновить монеты пользователя (для отладки)
app.post("/api/update-coins", express.json(), (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ 
      success: false, 
      error: 'Требуется авторизация' 
    });
  }
  
  try {
    const decoded = jwt.verify(token, SECRET);
    const userId = decoded.id;
    const { coins } = req.body;
    
    if (typeof coins !== 'number') {
      return res.status(400).json({ 
        success: false, 
        error: 'Количество монет должно быть числом' 
      });
    }
    
    db.run('UPDATE users SET coins = ? WHERE id = ?', [coins, userId], function(err) {
      if (err) {
        console.error('❌ Ошибка обновления монет:', err);
        return res.status(500).json({ 
          success: false, 
          error: 'Ошибка обновления монет' 
        });
      }
      
      res.json({ 
        success: true, 
        message: `Баланс обновлен: ${coins} монет`,
        coins: coins
      });
    });
    
  } catch (error) {
    console.error('❌ Ошибка верификации токена:', error);
    return res.status(401).json({ 
      success: false, 
      error: 'Неверный или истёкший токен' 
    });
  }
});

// ====== QUESTIONS ======
// Проверяем наличие файла вопросов
const questionsPath = path.join(__dirname, "questions.json");
let QUESTIONS = [];
try {
  if (fs.existsSync(questionsPath)) {
    QUESTIONS = JSON.parse(fs.readFileSync(questionsPath, "utf8"));
    console.log(`✅ Загружено ${QUESTIONS.length} вопросов`);
  } else {
    console.log('⚠️ Файл questions.json не найден, создаем пример...');
    QUESTIONS = [
      { question: "Что можно сломать, даже не трогая?", answers: ["Обещание", "Молчание", "Сердце", "Настроение", "Правила"] },
      { question: "Что становится больше, если его перевернуть?", answers: ["Число 6", "Песочные часы", "Гора", "Воронка", "Конус"] }
    ];
    fs.writeFileSync(questionsPath, JSON.stringify(QUESTIONS, null, 2));
  }
} catch (err) {
  console.error('❌ Ошибка загрузки вопросов:', err);
}

// ====== GAME ======
const rooms = new Map();

function createRoom() {
  return {
    code: nanoid(6).toUpperCase(),
    players: new Map(), // socketId → { name, score, userId, username }
    phase: "lobby",
    index: 0,
    question: null,
    timeLeft: 60,
    timer: null
  };
}

// ====== SOCKET ======
io.on("connection", (socket) => {
  console.log('👤 Подключился клиент:', socket.id);
  
  // Функция для аутентификации через сокет
  function authSocket() {
    try {
      const token = socket.handshake.auth?.token || socket.handshake.query?.token;
      if (!token) return null;
      return jwt.verify(token, SECRET);
    } catch {
      return null;
    }
  }
  
  const auth = authSocket();
  socket.userId = auth?.id || null;
  socket.username = auth?.username || null;
  
  socket.on("room:create", () => {
    const room = createRoom();
    rooms.set(room.code, room);
    socket.join(room.code);
    socket.emit("room:created", { code: room.code });
    console.log(`🎮 Создана комната: ${room.code}`);
  });
  
  socket.on("room:join", ({ code, name }) => {
    const room = rooms.get(code);
    if (!room) {
      socket.emit("error:msg", "Комната не найдена");
      return;
    }
    
    // Используем имя пользователя из БД если есть авторизация
    const playerName = socket.username || name || "Гость";
    
    room.players.set(socket.id, {
      name: playerName,
      score: 0,
      userId: socket.userId,
      username: socket.username
    });
    
    socket.join(code);
    
    // Отправляем обновление состояния комнаты
    const players = [...room.players.values()].map(p => ({
      name: p.name,
      score: p.score,
      userId: p.userId
    }));
    
    io.to(code).emit("room:update", { 
      code, 
      players,
      phase: room.phase,
      playerCount: room.players.size
    });
    
    console.log(`👥 ${playerName} присоединился к комнате ${code}`);
  });
  
  socket.on("answer", ({ code, answer, points = 0 }) => {
    const room = rooms.get(code);
    if (!room) return;
    
    const player = room.players.get(socket.id);
    if (!player) return;
    
    player.score += points;
    
    // МОНЕТЫ ЗА ПРАВИЛЬНЫЙ ОТВЕТ
    if (points > 0 && player.userId) {
      const coinsForAnswer = Math.floor(points / 5); // +1 монета за каждые 5 очков
      
      db.run(
        "UPDATE users SET coins = coins + ? WHERE id = ?",
        [coinsForAnswer, player.userId]
      );
      
      // Отправляем игроку уведомление
      socket.emit("coins:earned", { 
        coins: coinsForAnswer, 
        reason: "Правильный ответ"
      });
    }
    
    player.lastAnswer = answer;
    
    // Обновляем всех игроков
    const players = [...room.players.values()].map(p => ({
      name: p.name,
      score: p.score,
      userId: p.userId
    }));
    
    io.to(code).emit("room:update", { 
      code, 
      players,
      phase: room.phase
    });
  });
  
  socket.on("game:finish", ({ code }) => {
    const room = rooms.get(code);
    if (!room) return;
    
    const sorted = [...room.players.values()].sort((a,b) => b.score - a.score);
    
    // Начисляем награды авторизованным игрокам
    sorted.slice(0,3).forEach((p,i) => {
      if (!p.userId) return;
      
      // НАЧИСЛЯЕМ МОНЕТЫ ЗА ИГРУ
      const scoreReward = [50, 30, 15][i] || 5; // Монеты за место
      const bonusCoins = Math.floor(p.score / 10); // +1 монета за каждые 10 очков
      
      const totalCoins = scoreReward + bonusCoins;
      
      db.run(
        "UPDATE users SET score = score + ?, coins = coins + ? WHERE id = ?",
        [p.score, totalCoins, p.userId]
      );
      
      console.log(`💰 Игрок ${p.name} получил ${totalCoins} монет (${scoreReward}+${bonusCoins})`);
    });
    
    io.to(code).emit("game:results", sorted);
    
    // Очищаем комнату через 30 секунд
    setTimeout(() => {
      rooms.delete(code);
      console.log(`🗑️ Комната ${code} удалена`);
    }, 30000);
  });
  
  socket.on("disconnect", () => {
    console.log('👋 Отключился клиент:', socket.id);
    
    // Удаляем игрока из всех комнат
    for (const [code, room] of rooms.entries()) {
      if (room.players.has(socket.id)) {
        const player = room.players.get(socket.id);
        room.players.delete(socket.id);
        
        // Если комната пустая, удаляем её
        if (room.players.size === 0) {
          rooms.delete(code);
          console.log(`🗑️ Комната ${code} удалена (пустая)`);
        } else {
          // Иначе обновляем остальных
          const players = [...room.players.values()].map(p => ({
            name: p.name,
            score: p.score,
            userId: p.userId
          }));
          
          io.to(code).emit("room:update", { 
            code, 
            players,
            phase: room.phase,
            playerCount: room.players.size
          });
        }
        break;
      }
    }
  });
});

// ====== ЗАПУСК ======
server.listen(PORT, () => {
  console.log(`✅ Server started on http://localhost:${PORT}`);
  console.log(`📊 API тест: http://localhost:${PORT}/api/test`);
  console.log(`👤 Регистрация: http://localhost:${PORT}/register.html`);
  console.log(`🔐 Вход: http://localhost:${PORT}/login.html`);
  console.log(`🛒 Магазин: http://localhost:3000/shop.html`);
  console.log(`👤 Профиль: http://localhost:3000/profile.html`);
});