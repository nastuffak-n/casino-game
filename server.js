const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

// Статическая директория для клиентских файлов
app.use(express.static(path.join(__dirname, 'public')));

// Хранение данных игры
let gameState = {
    players: [],
    rounds: [],
    currentRound: 0,
    maxRounds: 40,
    playerBets: {},
    status: 'waiting' // waiting, playing, results, finished
};

// Проверка уникальности имени игрока
function isPlayerNameUnique(name) {
    return !gameState.players.some(player => player.name === name);
}

// Основная логика сервера
io.on('connection', (socket) => {
    console.log('Новое подключение:', socket.id);

    // Отправляем текущее состояние игры новому клиенту
    socket.emit('game-state', gameState);

    // Обработка добавления игрока
    socket.on('add-player', (playerData) => {
        if (gameState.players.length >= 25) {
            socket.emit('error', 'Максимум 25 игроков');
            return;
        }

        if (!playerData.name.trim()) {
            socket.emit('error', 'Имя игрока не может быть пустым');
            return;
        }

        if (!isPlayerNameUnique(playerData.name)) {
            socket.emit('error', 'Игрок с таким именем уже существует');
            return;
        }

        const newPlayer = {
            id: socket.id,
            name: playerData.name,
            avatar: playerData.avatar,
            balance: 300,
            ready: false,
            connected: true
        };

        gameState.players.push(newPlayer);
        io.emit('game-state', gameState);
    });

    // Обработка начала игры
    socket.on('start-game', () => {
        if (gameState.players.length < 2) {
            socket.emit('error', 'Нужно как минимум 2 игрока');
            return;
        }

        gameState.status = 'playing';
        gameState.currentRound = 0;
        io.emit('game-state', gameState);
    });

    // Обработка ставки игрока
    socket.on('place-bet', (betData) => {
        const player = gameState.players.find(p => p.id === socket.id);
        if (!player) return;

        const { amount, selectedPlayerId } = betData;

        if (amount < 10 || amount % 10 !== 0) {
            socket.emit('error', 'Ставка должна быть кратной 10');
            return;
        }

        if (amount > player.balance) {
            socket.emit('error', 'Недостаточно средств');
            return;
        }

        gameState.playerBets[socket.id] = {
            amount,
            selectedPlayer: selectedPlayerId
        };

        player.ready = true;

        // Проверяем, все ли сделали ставки
        const allReady = gameState.players.every(p => p.ready);
        if (allReady) {
            calculateRoundResults();
        }

        io.emit('game-state', gameState);
    });

    // Расчет результатов раунда
    function calculateRoundResults() {
        const currentRound = gameState.rounds[gameState.currentRound];
        if (!currentRound) return;

        gameState.players.forEach(player => {
            const bet = gameState.playerBets[player.id];
            if (bet) {
                const isCorrect = bet.selectedPlayer === currentRound.correctPlayer;
                if (isCorrect) {
                    player.balance += bet.amount;
                } else {
                    player.balance -= bet.amount;
                }
            }
        });

        gameState.status = 'results';
        io.emit('game-state', gameState);
    }

    // Переход к следующему раунду
    socket.on('next-round', () => {
        gameState.currentRound++;
        
        if (gameState.currentRound >= gameState.rounds.length || gameState.currentRound >= gameState.maxRounds) {
            gameState.status = 'finished';
        } else {
            gameState.status = 'playing';
            // Сбрасываем готовность игроков
            gameState.players.forEach(player => {
                player.ready = false;
            });
            gameState.playerBets = {};
        }
        
        io.emit('game-state', gameState);
    });

    // Обработка отключения игрока
    socket.on('disconnect', () => {
        console.log('Отключился:', socket.id);
        const playerIndex = gameState.players.findIndex(p => p.id === socket.id);
        if (playerIndex !== -1) {
            gameState.players[playerIndex].connected = false;
            io.emit('game-state', gameState);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Сервер запущен на порту ${PORT}`);
});