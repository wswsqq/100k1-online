// fix-database.js
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

// Путь к базе данных
const dbPath = path.join(__dirname, 'database.db');

// Проверяем существование файла
if (!fs.existsSync(dbPath)) {
    console.log('⚠️  Файл database.db не найден. Создаем новый...');
}

// Подключаемся к базе данных
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('❌ Ошибка подключения к БД:', err.message);
        process.exit(1);
    }
    console.log('✅ Подключение к БД успешно');
});

// Создаем таблицу games
db.run(`
    CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        game_name TEXT NOT NULL,
        score INTEGER DEFAULT 0,
        played_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
`, (err) => {
    if (err) {
        console.error('❌ Ошибка создания таблицы games:', err.message);
    } else {
        console.log('✅ Таблица games создана/проверена');
    }
});

// Создаем другие таблицы, которые могут понадобиться
db.run(`
    CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        price INTEGER NOT NULL,
        data TEXT
    )
`, (err) => {
    if (err) {
        console.error('❌ Ошибка создания таблицы items:', err.message);
    } else {
        console.log('✅ Таблица items создана/проверена');
    }
});

db.run(`
    CREATE TABLE IF NOT EXISTS user_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        item_id INTEGER NOT NULL,
        equipped BOOLEAN DEFAULT 0,
        purchased_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (item_id) REFERENCES items(id)
    )
`, (err) => {
    if (err) {
        console.error('❌ Ошибка создания таблицы user_items:', err.message);
    } else {
        console.log('✅ Таблица user_items создана/проверена');
    }
});

// Проверяем существующие таблицы
db.all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name", (err, tables) => {
    if (err) {
        console.error('Ошибка при получении таблиц:', err.message);
    } else {
        console.log('\n📊 Список таблиц в базе данных:');
        tables.forEach(table => console.log(`  - ${table.name}`));
    }
    
    // Закрываем соединение
    db.close((err) => {
        if (err) {
            console.error('Ошибка при закрытии БД:', err.message);
        } else {
            console.log('\n✅ Все таблицы созданы. Теперь запустите сервер: npm start');
        }
    });
});