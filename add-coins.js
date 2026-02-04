// add-coins.js
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./db.sqlite');

// Найти пользователя
db.get("SELECT id, username, coins FROM users WHERE username = ?", ['test'], (err, user) => {
  if (err) {
    console.error('❌ Ошибка:', err);
    db.close();
    return;
  }
  
  if (!user) {
    console.log('❌ Пользователь не найден');
    db.close();
    return;
  }
  
  console.log(`👤 Найден пользователь: ${user.username} (ID: ${user.id})`);
  console.log(`💰 Текущий баланс: ${user.coins} монет`);
  
  // Добавляем 1000 монет
  const newAmount = user.coins + 1000;
  
  db.run("UPDATE users SET coins = ? WHERE id = ?", [newAmount, user.id], function(err) {
    if (err) {
      console.error('❌ Ошибка обновления:', err);
    } else {
      console.log(`✅ Баланс обновлен: ${user.coins} → ${newAmount} монет`);
    }
    db.close();
  });
});