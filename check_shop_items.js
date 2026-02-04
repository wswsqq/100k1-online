// check_shop_items.js
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./db.sqlite');

console.log('🛍️ ПРОВЕРКА ТОВАРОВ В МАГАЗИНЕ:\n');

// 1. Проверяем типы предметов
db.all(`SELECT type, COUNT(*) as count FROM shop_items GROUP BY type ORDER BY count DESC`, (err, types) => {
    if (err) {
        console.error('Ошибка:', err);
        db.close();
        return;
    }
    
    console.log('📊 ТИПЫ ПРЕДМЕТОВ:');
    types.forEach(t => {
        console.log(`   ${t.type}: ${t.count} шт.`);
    });
    
    console.log('\n🔍 ПРЕДМЕТЫ пользователя "test" (ID: 2):');
    
    // 2. Проверяем что купил пользователь test
    db.all(`
        SELECT 
            si.id,
            si.name,
            si.type,
            si.description,
            si.price,
            i.equipped,
            i.purchased_at
        FROM inventory i
        JOIN shop_items si ON i.item_id = si.id
        WHERE i.user_id = 2
        ORDER BY i.equipped DESC, si.type
    `, (err, items) => {
        if (err) {
            console.error('Ошибка:', err);
            db.close();
            return;
        }
        
        if (items.length === 0) {
            console.log('   ❌ У пользователя нет предметов в инвентаре');
        } else {
            console.log(`   📦 Всего предметов: ${items.length}\n`);
            
            items.forEach((item, i) => {
                const equipped = item.equipped ? '✅ НАДЕТО' : '📦 В инвентаре';
                console.log(`   ${i + 1}. ${item.name} (${item.type})`);
                console.log(`      ${item.description}`);
                console.log(`      Цена: ${item.price} монет`);
                console.log(`      Статус: ${equipped}`);
                console.log(`      Куплено: ${item.purchased_at}`);
                console.log('');
            });
        }
        
        // 3. Проверяем надетые предметы
        console.log('🎯 НАДЕТЫЕ ПРЕДМЕТЫ пользователя "test":');
        db.all(`
            SELECT 
                si.name,
                si.type,
                si.data
            FROM inventory i
            JOIN shop_items si ON i.item_id = si.id
            WHERE i.user_id = 2 AND i.equipped = 1
        `, (err, equippedItems) => {
            if (err) {
                console.error('Ошибка:', err);
                db.close();
                return;
            }
            
            if (equippedItems.length === 0) {
                console.log('   ❌ Нет надетых предметов');
            } else {
                equippedItems.forEach((item, i) => {
                    console.log(`   ${i + 1}. ${item.name} (${item.type})`);
                    try {
                        const data = JSON.parse(item.data || '{}');
                        console.log(`      Данные: ${JSON.stringify(data)}`);
                    } catch (e) {
                        console.log(`      Данные: ${item.data}`);
                    }
                });
            }
            
            db.close();
        });
    });
});