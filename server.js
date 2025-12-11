require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const User = require('./models/User');
const CallHistory = require('./models/CallHistory');
const Friend = require('./models/Friend');
const DirectMessage = require('./models/DirectMessage');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://mix:mix@mix.dnl3kei.mongodb.net/videocall?retryWrites=true&w=majority';
mongoose.connect(MONGODB_URI)
    .then(() => console.log('✅ Connected to MongoDB'))
    .catch(err => console.error('❌ MongoDB connection error:', err));

// JWT Secret
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-this';

// Store active rooms and users
const rooms = new Map();
const activeUsers = new Map();

// ==================== AUTH ROUTES ====================

// Register
app.post('/api/auth/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;

        // Check if user exists
        const existingUser = await User.findOne({ $or: [{ email }, { username }] });
        if (existingUser) {
            return res.status(400).json({ error: 'User already exists' });
        }

        // Create user
        const user = new User({
            username,
            email,
            password,
            avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`
        });
        await user.save();

        // Generate token
        const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });

        res.json({
            token,
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                avatar: user.avatar,
                friendCode: user.friendCode
            }
        });
    } catch (error) {
        console.error('Register error:', error);
        res.status(500).json({ error: 'Registration failed' });
    }
});

// Login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Find user
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Check password
        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Update last active
        user.lastActive = new Date();
        await user.save();

        // Generate token
        const token = jwt.sign({ userId: user._id }, JWT_SECRET, { expiresIn: '7d' });

        res.json({
            token,
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                avatar: user.avatar,
                friendCode: user.friendCode
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// Get user profile
app.get('/api/auth/me', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await User.findById(decoded.userId).select('-password');

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        res.json({ user });
    } catch (error) {
        res.status(401).json({ error: 'Invalid token' });
    }
});

// Get call history
app.get('/api/calls/history', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const calls = await CallHistory.find({
            'participants.userId': decoded.userId
        }).sort({ startedAt: -1 }).limit(50);

        res.json({ calls });
    } catch (error) {
        console.error('Get history error:', error);
        res.status(500).json({ error: 'Failed to fetch call history' });
    }
});

// ==================== FRIEND ROUTES ====================

// Add friend by friend code
app.post('/api/friends/add', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const { friendCode } = req.body;

        // Find friend by code
        const friend = await User.findOne({ friendCode });
        if (!friend) {
            return res.status(404).json({ error: 'ユーザーが見つかりません' });
        }

        // Can't add yourself
        if (friend._id.toString() === decoded.userId) {
            return res.status(400).json({ error: '自分自身を追加できません' });
        }

        // Check if already friends or request exists
        const existing = await Friend.findOne({
            $or: [
                { userId: decoded.userId, friendId: friend._id },
                { userId: friend._id, friendId: decoded.userId }
            ]
        });

        if (existing) {
            if (existing.status === 'accepted') {
                return res.status(400).json({ error: '既にフレンドです' });
            }
            return res.status(400).json({ error: 'フレンドリクエスト送信済みです' });
        }

        // Create friend request
        const friendRequest = new Friend({
            userId: decoded.userId,
            friendId: friend._id,
            status: 'pending'
        });
        await friendRequest.save();

        // Emit real-time notification
        const senderUser = await User.findById(decoded.userId);
        io.emit(`friend-request-${friend._id}`, {
            from: {
                id: senderUser._id,
                username: senderUser.username,
                avatar: senderUser.avatar,
                friendCode: senderUser.friendCode
            },
            requestId: friendRequest._id
        });

        res.json({ message: 'フレンドリクエストを送信しました', request: friendRequest });
    } catch (error) {
        console.error('Add friend error:', error);
        res.status(500).json({ error: 'Failed to send friend request' });
    }
});

// Get friends and pending requests
app.get('/api/friends', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        // Get accepted friends
        const friends = await Friend.getFriends(decoded.userId);

        // Get pending requests (received)
        const pendingRequests = await Friend.getPendingRequests(decoded.userId);

        // Format friends list
        const friendsList = friends.map(f => {
            const friendUser = f.userId._id.toString() === decoded.userId ? f.friendId : f.userId;
            return {
                id: friendUser._id,
                username: friendUser.username,
                email: friendUser.email,
                avatar: friendUser.avatar,
                status: friendUser.status,
                friendCode: friendUser.friendCode
            };
        });

        res.json({
            friends: friendsList,
            pendingRequests: pendingRequests.map(r => ({
                requestId: r._id,
                from: {
                    id: r.userId._id,
                    username: r.userId.username,
                    avatar: r.userId.avatar,
                    friendCode: r.userId.friendCode
                },
                createdAt: r.createdAt
            }))
        });
    } catch (error) {
        console.error('Get friends error:', error);
        res.status(500).json({ error: 'Failed to fetch friends' });
    }
});

// Accept friend request
app.post('/api/friends/accept/:requestId', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const friendRequest = await Friend.findById(req.params.requestId);

        if (!friendRequest) {
            return res.status(404).json({ error: 'Request not found' });
        }

        if (friendRequest.friendId.toString() !== decoded.userId) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        friendRequest.status = 'accepted';
        friendRequest.acceptedAt = new Date();
        await friendRequest.save();

        // Notify sender
        io.emit(`friend-accepted-${friendRequest.userId}`, {
            friendId: decoded.userId
        });

        res.json({ message: 'フレンドリクエストを承認しました' });
    } catch (error) {
        console.error('Accept friend error:', error);
        res.status(500).json({ error: 'Failed to accept friend request' });
    }
});

// Reject friend request
app.post('/api/friends/reject/:requestId', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const friendRequest = await Friend.findById(req.params.requestId);

        if (!friendRequest) {
            return res.status(404).json({ error: 'Request not found' });
        }

        if (friendRequest.friendId.toString() !== decoded.userId) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        await Friend.findByIdAndDelete(req.params.requestId);

        res.json({ message: 'フレンドリクエストを拒否しました' });
    } catch (error) {
        console.error('Reject friend error:', error);
        res.status(500).json({ error: 'Failed to reject friend request' });
    }
});

// Remove friend
app.delete('/api/friends/:friendId', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        await Friend.findOneAndDelete({
            $or: [
                { userId: decoded.userId, friendId: req.params.friendId },
                { userId: req.params.friendId, friendId: decoded.userId }
            ]
        });

        res.json({ message: 'フレンドを削除しました' });
    } catch (error) {
        console.error('Remove friend error:', error);
        res.status(500).json({ error: 'Failed to remove friend' });
    }
});

// ==================== DIRECT MESSAGE ROUTES ====================

// Get all conversations
app.get('/api/dm/conversations', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        const conversations = await DirectMessage.find({
            participants: decoded.userId
        }).populate('participants', 'username email avatar status friendCode')
            .sort({ lastMessage: -1 });

        const formattedConversations = conversations.map(conv => {
            const otherUser = conv.participants.find(p => p._id.toString() !== decoded.userId);
            const lastMsg = conv.messages[conv.messages.length - 1];

            return {
                id: conv._id,
                friend: {
                    id: otherUser._id,
                    username: otherUser.username,
                    avatar: otherUser.avatar,
                    status: otherUser.status
                },
                lastMessage: lastMsg ? {
                    content: lastMsg.content,
                    timestamp: lastMsg.timestamp,
                    senderId: lastMsg.senderId
                } : null,
                unreadCount: conv.getUnreadCount(decoded.userId)
            };
        });

        res.json({ conversations: formattedConversations });
    } catch (error) {
        console.error('Get conversations error:', error);
        res.status(500).json({ error: 'Failed to fetch conversations' });
    }
});

// Get messages in a conversation
app.get('/api/dm/:conversationId', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        const conversation = await DirectMessage.findById(req.params.conversationId)
            .populate('participants', 'username email avatar status friendCode');

        if (!conversation) {
            return res.status(404).json({ error: 'Conversation not found' });
        }

        // Check if user is participant
        if (!conversation.participants.some(p => p._id.toString() === decoded.userId)) {
            return res.status(403).json({ error: 'Unauthorized' });
        }

        res.json({
            conversation: {
                id: conversation._id,
                participants: conversation.participants,
                messages: conversation.messages
            }
        });
    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ error: 'Failed to fetch messages' });
    }
});

// Send DM
app.post('/api/dm/send', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const { friendId, message } = req.body;

        // Check if friends
        const areFriends = await Friend.areFriends(decoded.userId, friendId);
        if (!areFriends) {
            return res.status(403).json({ error: 'フレンドではありません' });
        }

        // Find or create conversation
        const conversation = await DirectMessage.findOrCreate(decoded.userId, friendId);

        // Add message
        const newMessage = await conversation.addMessage(decoded.userId, message);

        // Emit real-time message
        io.emit(`dm-${friendId}`, {
            conversationId: conversation._id,
            message: newMessage,
            from: decoded.userId
        });

        res.json({ message: newMessage });
    } catch (error) {
        console.error('Send DM error:', error);
        res.status(500).json({ error: 'Failed to send message' });
    }
});

// Mark messages as read
app.put('/api/dm/:conversationId/read', async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        if (!token) {
            return res.status(401).json({ error: 'No token provided' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);

        const conversation = await DirectMessage.findById(req.params.conversationId);
        if (!conversation) {
            return res.status(404).json({ error: 'Conversation not found' });
        }

        await conversation.markAsRead(decoded.userId);

        res.json({ message: 'Messages marked as read' });
    } catch (error) {
        console.error('Mark read error:', error);
        res.status(500).json({ error: 'Failed to mark messages as read' });
    }
});

// ==================== SOCKET.IO SIGNALING ====================

io.on('connection', (socket) => {
    console.log('🔌 User connected:', socket.id);

    // Join room
    socket.on('join-room', async ({ roomId, userId, username }) => {
        socket.join(roomId);

        // Store user info
        activeUsers.set(socket.id, { userId, username, roomId });

        // Initialize room if doesn't exist
        if (!rooms.has(roomId)) {
            rooms.set(roomId, {
                participants: [],
                callHistory: null
            });
        }

        const room = rooms.get(roomId);
        room.participants.push({ socketId: socket.id, userId, username });

        // Create call history record
        if (!room.callHistory) {
            const callHistory = new CallHistory({
                roomId,
                participants: [{
                    userId,
                    username,
                    joinedAt: new Date()
                }]
            });
            await callHistory.save();
            room.callHistory = callHistory._id;
        } else {
            // Add participant to existing call
            const callHistory = await CallHistory.findById(room.callHistory);
            if (callHistory) {
                callHistory.participants.push({
                    userId,
                    username,
                    joinedAt: new Date()
                });
                await callHistory.save();
            }
        }

        // Notify others in room
        socket.to(roomId).emit('user-joined', { socketId: socket.id, username });

        // Send existing participants to new user
        const otherParticipants = room.participants
            .filter(p => p.socketId !== socket.id)
            .map(p => ({ socketId: p.socketId, username: p.username }));

        socket.emit('existing-participants', otherParticipants);

        console.log(`👥 ${username} joined room ${roomId}`);
    });

    // WebRTC Signaling
    socket.on('offer', ({ offer, to }) => {
        socket.to(to).emit('offer', { offer, from: socket.id });
    });

    socket.on('answer', ({ answer, to }) => {
        socket.to(to).emit('answer', { answer, from: socket.id });
    });

    socket.on('ice-candidate', ({ candidate, to }) => {
        socket.to(to).emit('ice-candidate', { candidate, from: socket.id });
    });

    // Chat messages
    socket.on('chat-message', ({ roomId, message, username }) => {
        io.to(roomId).emit('chat-message', {
            username,
            message,
            timestamp: new Date()
        });
    });

    // Disconnect
    socket.on('disconnect', async () => {
        console.log('🔌 User disconnected:', socket.id);

        const userInfo = activeUsers.get(socket.id);
        if (userInfo) {
            const { roomId, username, userId } = userInfo;

            // Update room
            if (rooms.has(roomId)) {
                const room = rooms.get(roomId);
                room.participants = room.participants.filter(p => p.socketId !== socket.id);

                // Update call history
                if (room.callHistory) {
                    const callHistory = await CallHistory.findById(room.callHistory);
                    if (callHistory) {
                        const participant = callHistory.participants.find(
                            p => p.userId && p.userId.toString() === userId
                        );
                        if (participant) {
                            participant.leftAt = new Date();
                        }

                        // End call if no participants left
                        if (room.participants.length === 0) {
                            callHistory.endedAt = new Date();
                            rooms.delete(roomId);
                        }

                        await callHistory.save();
                    }
                }

                // Notify others
                socket.to(roomId).emit('user-left', { socketId: socket.id, username });
            }

            activeUsers.delete(socket.id);
        }
    });
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});
