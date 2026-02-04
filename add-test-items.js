// add-test-items.js
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./db.sqlite');

// ID пользователя test (обычно 1 или 2, проверьте в БД)
const userId = 3; // или ваш ID

// ID предметов из shop_items
const itemsToAdd = [
    { itemId: 21, type: 'border' },    // Синяя рамка
    { itemId: 41, type: 'background' }, // Синий фон
    { itemId: 61, type: 'title' },     // Знаток
    { itemId: 1, type: 'avatar' }      // Смайлик
];

db.serialize(() => {
    itemsToAdd.forEach(({ itemId, type }) => {
        // Проверяем, есть ли уже предмет
        db.get(
            'SELECT id FROM inventory WHERE user_id = ? AND item_id = ?',
            [userId, itemId],
            (err, row) => {
                if (!row) {
                    // Добавляем предмет
                    db.run(
                        'INSERT INTO inventory (user_id, item_id) VALUES (?, ?)',
                        [userId, itemId],
                        function(err) {
                            if (err) {
                                console.error(`❌ Ошибка добавления предмета ${itemId}:`, err);
                            } else {
                                console.log(`✅ Предмет ${itemId} добавлен в инвентарь`);
                                
                                // Если это первый предмет такого типа, надеваем его
                                if (type) {
                                    db.get(
                                        `SELECT COUNT(*) as count FROM inventory i 
                                         JOIN shop_items s ON i.item_id = s.id 
                                         WHERE i.user_id = ? AND s.type = ?`,
                                        [userId, type],
                                        (err, row) => {
                                            if (row.count === 1) {
                                                db.run(
                                                    'UPDATE inventory SET equipped = 1 WHERE id = ?',
                                                    [this.lastID],
                                                    (err) => {
                                                        if (err) {
                                                            console.error(`❌ Ошибка экипировки:`, err);
                                                        } else {
                                                            console.log(`🎯 Предмет ${itemId} экипирован`);
                                                        }
                                                    }
                                                );
                                            }
                                        }
                                    );
                                }
                            }
                        }
                    );
                } else {
                    console.log(`⚠️ Предмет ${itemId} уже в инвентаре`);
                }
            }
        );
    });
    
    // Обновляем пользователя
    db.run(
        `UPDATE users SET 
            border_color = 'linear-gradient(135deg, #3b82f6, #2563eb)',
            background_color = 'linear-gradient(135deg, #1e3a8a, #1e40af)',
            title = 'Знаток 🧠',
            avatar = '😊'
         WHERE id = ?`,
        [userId],
        (err) => {
            if (err) {
                console.error('❌ Ошибка обновления пользователя:', err);
            } else {
                console.log('✅ Профиль пользователя обновлен');
            }
        }
    );
});

db.close();