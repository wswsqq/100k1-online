// check_db.js
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./db.sqlite');

console.log('=== ПРОВЕРКА СТРУКТУРЫ БАЗЫ ДАННЫХ ===\n');

// 1. Проверяем все таблицы в базе
db.all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;", (err, tables) => {
    if (err) {
        console.error('Ошибка при получении списка таблиц:', err);
        db.close();
        return;
    }
    
    console.log('📊 НАЙДЕННЫЕ ТАБЛИЦЫ:');
    tables.forEach(table => {
        console.log(`  - ${table.name}`);
    });
    
    console.log('\n' + '='.repeat(50) + '\n');
    
    // 2. Для каждой таблицы показываем структуру
    let tablesChecked = 0;
    
    tables.forEach(table => {
        db.all(`PRAGMA table_info(${table.name});`, (err, columns) => {
            tablesChecked++;
            
            console.log(`📋 СТРУКТУРА ТАБЛИЦЫ "${table.name}":`);
            if (columns.length === 0) {
                console.log('   (таблица пуста или не существует)');
            } else {
                console.log('┌─────┬────────────────────┬──────────────┬─────────┬───────────┐');
                console.log('│ #   │ Имя столбца        │ Тип          │ NULL?   │ По умолч. │');
                console.log('├─────┼────────────────────┼──────────────┼─────────┼───────────┤');
                
                columns.forEach((col, index) => {
                    const num = (index + 1).toString().padEnd(3);
                    const name = col.name.padEnd(18);
                    const type = col.type.padEnd(12);
                    const notnull = col.notnull ? 'NO' : 'YES';
                    const dflt = col.dflt_value || 'NULL';
                    
                    console.log(`│ ${num} │ ${name} │ ${type} │ ${notnull.padEnd(7)} │ ${dflt.toString().padEnd(9)} │`);
                });
                
                console.log('└─────┴────────────────────┴──────────────┴─────────┴───────────┘');
            }
            
            console.log('\n' + '-'.repeat(50) + '\n');
            
            // 3. Если это таблица users, покажем несколько записей для примера
            if (table.name === 'users') {
                db.all(`SELECT * FROM ${table.name} LIMIT 3;`, (err, rows) => {
                    console.log(`👥 ПЕРВЫЕ 3 ЗАПИСИ ИЗ "users":`);
                    if (rows.length === 0) {
                        console.log('   (нет записей)');
                    } else {
                        rows.forEach((row, i) => {
                            console.log(`\n   Запись ${i + 1}:`);
                            Object.entries(row).forEach(([key, value]) => {
                                console.log(`     ${key}: ${value}`);
                            });
                        });
                    }
                    console.log('\n' + '-'.repeat(50) + '\n');
                    
                    // 4. Проверяем инвентарь после проверки всех таблиц
                    if (tablesChecked === tables.length) {
                        checkInventoryTables();
                    }
                });
            } else if (table.name.includes('inventory') || table.name.includes('shop')) {
                // 5. Проверяем наличие данных в таблицах инвентаря/магазина
                db.all(`SELECT COUNT(*) as count FROM ${table.name};`, (err, result) => {
                    const count = result ? result[0]?.count : 0;
                    console.log(`📦 Количество записей в "${table.name}": ${count}`);
                    
                    if (count > 0 && count <= 5) {
                        db.all(`SELECT * FROM ${table.name} LIMIT 3;`, (err, items) => {
                            if (items && items.length > 0) {
                                console.log(`   Примеры записей:`);
                                items.forEach((item, i) => {
                                    console.log(`   ${i + 1}. ${JSON.stringify(item)}`);
                                });
                            }
                        });
                    }
                });
            }
            
            // 6. Когда все таблицы проверены
            if (tablesChecked === tables.length) {
                setTimeout(() => {
                    checkInventoryTables();
                }, 100);
            }
        });
    });
    
    if (tables.length === 0) {
        checkInventoryTables();
    }
});

function checkInventoryTables() {
    console.log('🔍 ПРОВЕРКА ТАБЛИЦ ДЛЯ ИНВЕНТАРЯ:');
    
    const inventoryTables = ['inventory', 'user_inventory', 'shop', 'shop_items', 'items'];
    let foundTables = [];
    
    inventoryTables.forEach(tableName => {
        db.all(`SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%${tableName}%'`, (err, result) => {
            if (result && result.length > 0) {
                foundTables.push(tableName);
            }
        });
    });
    
    setTimeout(() => {
        if (foundTables.length > 0) {
            console.log('✅ Найдены таблицы инвентаря:');
            foundTables.forEach(table => console.log(`   - ${table}`));
        } else {
            console.log('❌ Таблицы инвентаря НЕ НАЙДЕНЫ!');
            console.log('\n💡 РЕКОМЕНДАЦИЯ:');
            console.log('   Нужно создать таблицы для инвентаря и магазина.');
            console.log('   Используйте команду из следующего шага.');
        }
        
        // 7. Проверяем наличие столбцов для монет и профиля
        console.log('\n💰 ПРОВЕРКА СИСТЕМЫ МОНЕТ И ПРОФИЛЯ:');
        db.get("SELECT * FROM users LIMIT 1", (err, user) => {
            if (user) {
                console.log('Доступные поля в таблице users:');
                Object.keys(user).forEach(key => {
                    const value = user[key];
                    console.log(`  - ${key}: ${value} (${typeof value})`);
                });
                
                // Проверяем конкретные поля
                const importantFields = ['coins', 'avatar', 'frame', 'title', 'background'];
                importantFields.forEach(field => {
                    if (user.hasOwnProperty(field)) {
                        console.log(`✅ Поле "${field}" существует: ${user[field]}`);
                    } else {
                        console.log(`❌ Поле "${field}" ОТСУТСТВУЕТ в таблице users`);
                    }
                });
            } else {
                console.log('Таблица users пуста или не существует');
            }
            
            console.log('\n' + '='.repeat(50));
            console.log('📋 ИТОГОВЫЙ ОТЧЕТ:');
            console.log('='.repeat(50));
            
            // Генерируем рекомендации
            db.all("SELECT name FROM sqlite_master WHERE type='table'", (err, allTables) => {
                const tableNames = allTables.map(t => t.name.toLowerCase());
                
                console.log('\n1. СТАТУС ТАБЛИЦ:');
                console.log('   ✅ users - ' + (tableNames.includes('users') ? 'есть' : 'ОТСУТСТВУЕТ!'));
                console.log('   ✅ inventory - ' + (tableNames.some(t => t.includes('inventory')) ? 'есть' : 'НУЖНО СОЗДАТЬ'));
                console.log('   ✅ shop_items - ' + (tableNames.some(t => t.includes('shop')) ? 'есть' : 'НУЖНО СОЗДАТЬ'));
                
                console.log('\n2. ДАЛЬНЕЙШИЕ ДЕЙСТВИЯ:');
                if (!tableNames.some(t => t.includes('inventory'))) {
                    console.log('   • Создать таблицы для инвентаря');
                }
                if (!tableNames.some(t => t.includes('shop'))) {
                    console.log('   • Создать таблицу товаров магазина');
                }
                
                console.log('\n3. КОМАНДА ДЛЯ ПРОВЕРКИ МОНЕТ:');
                console.log('   node -e "const d=require(\'sqlite3\').Database(\'./db.sqlite\'); d.get(\'SELECT username, coins FROM users LIMIT 5\',(e,r)=>{console.log(r);d.close();});"');
                
                db.close();
            });
        });
    }, 200);
}

// Обработка ошибок
db.on('error', (err) => {
    console.error('Ошибка базы данных:', err);
});