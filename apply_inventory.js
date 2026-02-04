// apply_inventory.js
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./db.sqlite');

async function updateUserAppearance() {
    console.log('🔄 Обновление внешнего вида пользователей из инвентаря...\n');
    
    // 1. Получаем всех пользователей с их надетыми предметами
    const query = `
        SELECT 
            u.id,
            u.username,
            u.coins,
            GROUP_CONCAT(CASE WHEN i.equipped = 1 THEN i.item_id END) as equipped_items
        FROM users u
        LEFT JOIN inventory i ON u.id = i.user_id AND i.equipped = 1
        GROUP BY u.id
        HAVING equipped_items IS NOT NULL
    `;
    
    db.all(query, async (err, users) => {
        if (err) {
            console.error('Ошибка при получении пользователей:', err);
            db.close();
            return;
        }
        
        console.log(`Найдено ${users.length} пользователей с надетыми предметами:\n`);
        
        for (const user of users) {
            console.log(`👤 Пользователь: ${user.username} (ID: ${user.id})`);
            console.log(`   Надетые предметы: ${user.equipped_items}`);
            
            // 2. Для каждого надетого предмета получаем его данные
            const itemsQuery = `
                SELECT si.type, si.data 
                FROM shop_items si
                WHERE si.id IN (${user.equipped_items})
            `;
            
            db.all(itemsQuery, async (err, items) => {
                if (err) {
                    console.error(`   Ошибка при получении предметов:`, err);
                    return;
                }
                
                let updates = {};
                
                // 3. Группируем предметы по типам
                items.forEach(item => {
                    const data = JSON.parse(item.data || '{}');
                    
                    switch(item.type) {
                        case 'avatar':
                            updates.avatar = data.emoji || '👤';
                            break;
                        case 'title':
                            updates.title = data.title || 'Новичок';
                            break;
                        case 'border':
                            updates.border_color = data.color || '#475569';
                            break;
                        case 'background':
                            updates.background_color = data.color || '#1f2937';
                            break;
                    }
                });
                
                // 4. Обновляем пользователя
                if (Object.keys(updates).length > 0) {
                    const setClause = Object.keys(updates)
                        .map(key => `${key} = ?`)
                        .join(', ');
                    
                    const values = Object.values(updates);
                    values.push(user.id);
                    
                    const updateQuery = `UPDATE users SET ${setClause} WHERE id = ?`;
                    
                    db.run(updateQuery, values, function(err) {
                        if (err) {
                            console.error(`   ❌ Ошибка обновления:`, err.message);
                        } else {
                            console.log(`   ✅ Обновлено:`, updates);
                            console.log(`   📝 Изменено записей:`, this.changes);
                        }
                    });
                } else {
                    console.log(`   ⚠️ Нет данных для обновления`);
                }
                
                console.log('');
            });
        }
        
        // Даем время на выполнение запросов
        setTimeout(() => {
            console.log('='.repeat(50));
            console.log('✅ Обновление завершено!');
            console.log('\n📋 Проверяем результаты:');
            
            // Проверяем пользователя test
            db.get(`SELECT username, avatar, title, border_color, background_color FROM users WHERE username = 'test'`, (err, user) => {
                if (err) {
                    console.error('Ошибка при проверке:', err);
                } else if (user) {
                    console.log('\n👤 ТЕКУЩИЙ ПРОФИЛЬ пользователя "test":');
                    console.log('   Аватар:', user.avatar);
                    console.log('   Титул:', user.title);
                    console.log('   Цвет рамки:', user.border_color);
                    console.log('   Цвет фона:', user.background_color);
                }
                
                db.close();
            });
        }, 1000);
    });
}

// Запускаем обновление
updateUserAppearance();