// public/js/profile.js

// Загрузка данных профиля
async function loadProfile() {
    try {
        console.log('Загрузка профиля...');
        const response = await fetch('/api/profile');
        
        if (!response.ok) {
            if (response.status === 401) {
                console.log('Не авторизован, перенаправление на логин');
                window.location.href = '/login.html';
                return;
            }
            throw new Error(`Ошибка ${response.status}: ${response.statusText}`);
        }
        
        const data = await response.json();
        console.log('Данные профиля получены:', data);
        updateProfileUI(data);
        
    } catch (error) {
        console.error('Ошибка загрузки профиля:', error);
        showError('Не удалось загрузить профиль. Проверьте соединение.');
    }
}

// Обновление интерфейса
function updateProfileUI(data) {
    const { user, equippedItems, inventory } = data;
    
    console.log('Обновление UI с данными:', { user, equippedItems, inventory });
    
    // Основная информация
    if (document.getElementById('username')) {
        document.getElementById('username').textContent = user.username;
    }
    
    if (document.title.includes('Загрузка')) {
        document.title = `Профиль ${user.username}`;
    }
    
    // Монеты
    const coinsElement = document.getElementById('coins-amount');
    if (coinsElement) {
        coinsElement.textContent = user.coins?.toLocaleString() || '0';
    }
    
    // Аватар и титул
    updateAvatarAndTitle(user);
    
    // Статистика
    updateStats(user);
    
    // Надетые предметы
    updateEquippedItems(equippedItems);
    
    // Инвентарь
    updateInventory(inventory);
}

// Обновление аватара и титула
function updateAvatarAndTitle(user) {
    const avatarElement = document.getElementById('avatar-frame');
    const titleElement = document.getElementById('user-title');
    
    if (avatarElement) {
        avatarElement.textContent = user.avatar || '👤';
        
        // Устанавливаем стили для рамки и фона
        if (user.border_color) {
            avatarElement.style.border = `4px solid ${user.border_color}`;
        } else {
            avatarElement.style.border = '4px solid #475569';
        }
        
        if (user.background_color) {
            if (user.background_color.includes('gradient')) {
                avatarElement.style.background = user.background_color;
            } else {
                avatarElement.style.backgroundColor = user.background_color;
            }
        } else {
            avatarElement.style.backgroundColor = '#1f2937';
        }
    }
    
    if (titleElement) {
        titleElement.textContent = user.title || 'Новичок';
    }
}

// Обновление статистики
function updateStats(user) {
    const stats = {
        'stat-total-score': user.total_score || 0,
        'stat-games-played': user.games_played || 0,
        'stat-wins': user.wins || 0,
        'stat-rating': `#${user.rating || 1}`
    };
    
    Object.entries(stats).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = value;
        }
    });
}

// Обновление надетых предметов
function updateEquippedItems(items) {
    console.log('Обновление надетых предметов:', items);
    
    const slots = {
        'border': {
            slotId: 'slot-frame',
            nameId: 'frame-name',
            descId: 'frame-description',
            btnId: 'frame-btn'
        },
        'background': {
            slotId: 'slot-background',
            nameId: 'background-name',
            descId: 'background-description',
            btnId: 'background-btn'
        },
        'title': {
            slotId: 'slot-title',
            nameId: 'title-name',
            descId: 'title-description',
            btnId: 'title-btn'
        },
        'avatar': {
            slotId: 'slot-avatar',
            nameId: 'avatar-name',
            descId: 'avatar-description',
            btnId: 'avatar-btn'
        }
    };
    
    Object.entries(slots).forEach(([type, { slotId, nameId, descId, btnId }]) => {
        const slot = document.getElementById(slotId);
        const item = items[type];
        
        if (slot) {
            if (item) {
                console.log(`Предмет ${type} найден:`, item);
                
                // Обновляем название
                const nameElement = document.getElementById(nameId);
                if (nameElement) {
                    nameElement.textContent = item.name;
                }
                
                // Обновляем описание
                const descElement = document.getElementById(descId);
                if (descElement) {
                    descElement.textContent = item.description || '';
                }
                
                // Обновляем кнопку
                const btnElement = document.getElementById(btnId);
                if (btnElement) {
                    btnElement.textContent = 'Снять';
                    btnElement.classList.add('equipped');
                    btnElement.onclick = () => unequipItem(item.id);
                }
                
                slot.classList.add('active');
            } else {
                console.log(`Предмет ${type} не найден`);
                slot.classList.remove('active');
                
                const btnElement = document.getElementById(btnId);
                if (btnElement) {
                    btnElement.textContent = getDefaultButtonText(type);
                    btnElement.classList.remove('equipped');
                    btnElement.onclick = () => openShopForType(type);
                }
            }
        }
    });
}

// Получить текст кнопки по умолчанию
function getDefaultButtonText(type) {
    const texts = {
        'border': 'Выбрать рамку',
        'background': 'Выбрать фон',
        'title': 'Выбрать титул',
        'avatar': 'Выбрать аватар'
    };
    return texts[type] || 'Выбрать';
}

// Открыть магазин для типа предмета
function openShopForType(type) {
    window.location.href = `/shop.html?category=${type}`;
}

// Обновление инвентаря
function updateInventory(items) {
    const container = document.getElementById('inventory-grid');
    if (!container) {
        console.error('Контейнер инвентаря не найден');
        return;
    }
    
    console.log('Обновление инвентаря, количество предметов:', items?.length || 0);
    
    container.innerHTML = '';
    
    if (!items || items.length === 0) {
        container.innerHTML = `
            <div class="empty-inventory" style="grid-column: 1 / -1; text-align: center; padding: 40px 20px; color: #94a3b8;">
                <div style="font-size: 48px;">📦</div>
                <h3>Инвентарь пуст</h3>
                <p>Посетите магазин, чтобы приобрести предметы!</p>
                <a href="/shop.html" style="display: inline-block; margin-top: 15px; padding: 10px 20px; background: #3b82f6; color: white; text-decoration: none; border-radius: 8px; font-weight: 500;">
                    Перейти в магазин
                </a>
            </div>
        `;
        return;
    }
    
    items.forEach(item => {
        const itemElement = document.createElement('div');
        itemElement.className = `inventory-item ${item.equipped ? 'equipped' : ''}`;
        
        // Получаем эмодзи для предмета
        const emoji = getItemEmoji(item);
        
        itemElement.innerHTML = `
            <div class="item-emoji">${emoji}</div>
            <div class="item-name">${item.name}</div>
        `;
        
        itemElement.title = `${item.name}\n${item.description || ''}\nТип: ${item.type}`;
        itemElement.onclick = () => equipItem(item.id);
        
        container.appendChild(itemElement);
    });
}

// Получение эмодзи для предмета
function getItemEmoji(item) {
    switch(item.type) {
        case 'avatar':
            try {
                const data = JSON.parse(item.data || '{}');
                return data.emoji || '👤';
            } catch {
                return '👤';
            }
        case 'border': return '🖼️';
        case 'background': return '🎨';
        case 'title': return '🏷️';
        default: return '📦';
    }
}

// Надеть предмет
async function equipItem(itemId) {
    try {
        console.log('Надевание предмета:', itemId);
        
        const response = await fetch('/api/equip-item', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({ itemId })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showMessage('Предмет надет!', 'success');
            setTimeout(() => {
                location.reload();
            }, 1000);
        } else {
            showMessage(result.error || 'Ошибка при надевании предмета', 'error');
            console.error('Ошибка от сервера:', result);
        }
    } catch (error) {
        console.error('Ошибка при надевании предмета:', error);
        showMessage('Ошибка соединения с сервером', 'error');
    }
}

// Снять предмет
async function unequipItem(itemId) {
    try {
        console.log('Снятие предмета:', itemId);
        
        if (!confirm('Снять этот предмет?')) {
            return;
        }
        
        const response = await fetch('/api/unequip-item', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({ itemId })
        });
        
        const result = await response.json();
        
        if (response.ok) {
            showMessage('Предмет снят!', 'success');
            setTimeout(() => {
                location.reload();
            }, 1000);
        } else {
            showMessage(result.error || 'Ошибка при снятии предмета', 'error');
            console.error('Ошибка от сервера:', result);
        }
    } catch (error) {
        console.error('Ошибка при снятии предмета:', error);
        showMessage('Ошибка соединения с сервером', 'error');
    }
}

// Вспомогательные функции
function showMessage(text, type = 'info') {
    // Удаляем старые сообщения
    document.querySelectorAll('.message').forEach(msg => msg.remove());
    
    const message = document.createElement('div');
    message.className = `message ${type}`;
    message.textContent = text;
    
    // Стили для сообщения
    message.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 12px 24px;
        background: ${type === 'success' ? '#10b981' : type === 'error' ? '#ef4444' : '#3b82f6'};
        color: white;
        border-radius: 10px;
        z-index: 1000;
        animation: slideIn 0.3s ease;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        font-weight: 500;
    `;
    
    document.body.appendChild(message);
    
    setTimeout(() => {
        message.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => message.remove(), 300);
    }, 3000);
}

function showError(text) {
    showMessage(text, 'error');
}

// Выход из системы
async function logout() {
    if (!confirm('Вы уверены, что хотите выйти?')) {
        return;
    }
    
    try {
        const response = await fetch('/api/logout', {
            method: 'POST'
        });
        
        if (response.ok) {
            window.location.href = '/login.html';
        } else {
            showMessage('Ошибка при выходе', 'error');
        }
    } catch (error) {
        console.error('Ошибка при выходе:', error);
        window.location.href = '/login.html';
    }
}

// Инициализация при загрузке страницы
document.addEventListener('DOMContentLoaded', () => {
    console.log('Страница профиля загружена');
    
    // Проверка авторизации
    checkAuth();
    
    // Загрузка профиля
    loadProfile();
    
    // Добавляем стили для анимаций, если их нет
    if (!document.querySelector('style[data-animations]')) {
        const style = document.createElement('style');
        style.setAttribute('data-animations', 'true');
        style.textContent = `
            @keyframes slideIn {
                from {
                    transform: translateX(100%);
                    opacity: 0;
                }
                to {
                    transform: translateX(0);
                    opacity: 1;
                }
            }
            
            @keyframes slideOut {
                from {
                    transform: translateX(0);
                    opacity: 1;
                }
                to {
                    transform: translateX(100%);
                    opacity: 0;
                }
            }
            
            @keyframes spin {
                to { transform: rotate(360deg); }
            }
            
            .loading {
                display: inline-block;
                width: 20px;
                height: 20px;
                border: 3px solid rgba(255, 255, 255, 0.3);
                border-radius: 50%;
                border-top-color: #3b82f6;
                animation: spin 1s ease-in-out infinite;
                margin-right: 8px;
            }
        `;
        document.head.appendChild(style);
    }
});

// Проверка авторизации
async function checkAuth() {
    try {
        const response = await fetch('/api/check-auth');
        
        if (!response.ok) {
            console.log('Пользователь не авторизован, перенаправление...');
            window.location.href = '/login.html';
        }
    } catch (error) {
        console.error('Ошибка проверки авторизации:', error);
        window.location.href = '/login.html';
    }
}

// Экспортируем функции для использования в консоли разработчика
window.equipItem = equipItem;
window.unequipItem = unequipItem;
window.logout = logout;
window.loadProfile = loadProfile;