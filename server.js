const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

app.use(express.static(path.join(__dirname, 'public')));

const rooms = new Map(); // roomId -> { password, hostId, viewers: Set }

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('create-room', ({ roomId, password }) => {
        if (rooms.has(roomId)) {
            socket.emit('error', 'Room already exists');
            return;
        }
        rooms.set(roomId, { password, hostId: socket.id, viewers: new Set() });
        socket.join(roomId);
        socket.emit('room-created', roomId);
        console.log(`Room created: ${roomId}`);
    });

    socket.on('join-room', ({ roomId, password }) => {
        const room = rooms.get(roomId);
        if (!room) {
            socket.emit('error', 'Room not found');
            return;
        }
        if (room.password !== password) {
            socket.emit('error', 'Incorrect password');
            return;
        }

        room.viewers.add(socket.id);
        socket.join(roomId);
        socket.emit('joined-room', { roomId, hostId: room.hostId });
        
        // If broadcasting is already active, send the header chunk immediately
        if (room.initChunk) {
            socket.emit('stream-chunk', room.initChunk);
        }

        // Notify everyone in the room of the new count
        io.to(roomId).emit('viewer-count', room.viewers.size);
        console.log(`User ${socket.id} joined room: ${roomId}`);
    });

    // High-Capacity Broadcasting Logic
    socket.on('broadcast-chunk', ({ roomId, chunk }) => {
        const room = rooms.get(roomId);
        if (room) {
            // Cache the first chunk (init segment) for late joiners
            if (!room.initChunk) {
                room.initChunk = chunk;
            }
            // Relay the video/audio chunk to all viewers in the room except the host
            socket.to(roomId).emit('stream-chunk', chunk);
        }
    });

    socket.on('stop-broadcast', (roomId) => {
        const room = rooms.get(roomId);
        if (room) delete room.initChunk;
        socket.to(roomId).emit('stream-stopped');
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        // Cleanup rooms if host leaves
        for (const [roomId, room] of rooms.entries()) {
            if (room.hostId === socket.id) {
                socket.to(roomId).emit('host-left');
                rooms.delete(roomId);
                console.log(`Room deleted (host left): ${roomId}`);
            } else if (room.viewers.has(socket.id)) {
                room.viewers.delete(socket.id);
                io.to(roomId).emit('viewer-count', room.viewers.size);
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
