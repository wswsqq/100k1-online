const bcrypt = require('bcrypt');
const sqlite3 = require('sqlite3').verbose();

const db = new sqlite3.Database('./database.db');

async function createTestUser() {
  const username = 'test';
  const password = '123456';
  
  // Проверяем, существует ли уже
  db.get('SELECT id FROM users WHERE username = ?', [username], async (err, row) => {
    if (err) {
      console.error('Ошибка:', err);
      return;
    }
    
    if (row) {
      console.log('✅ Тестовый пользователь уже существует');
      db.close();
      return;
    }
    
    // Хешируем пароль
    const hashedPassword = await bcrypt.hash(password, 10);
    
    // Создаём пользователя
    db.run(
      'INSERT INTO users (username, password_hash, coins) VALUES (?, ?, ?)',
      [username, hashedPassword, 500],
      function(err) {
        if (err) {
          console.error('Ошибка создания:', err);
        } else {
          console.log('✅ Тестовый пользователь создан:');
          console.log('   Логин: test');
          console.log('   Пароль: 123456');
          console.log('   Монеты: 500');
        }
        db.close();
      }
    );
  });
}

createTestUser();