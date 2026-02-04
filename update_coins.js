const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./db.sqlite');

db.run(
    "UPDATE users SET coins = 100000 WHERE username LIKE '%test%' OR username LIKE '%user%'",
    function(err) {
        if (err) {
            console.error('Ошибка:', err.message);
        } else {
            console.log('Обновлено записей:', this.changes);
        }
        db.close();
    }
);