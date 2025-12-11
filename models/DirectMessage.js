const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
    senderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    content: {
        type: String,
        required: true
    },
    type: {
        type: String,
        enum: ['text', 'call-start', 'call-end'],
        default: 'text'
    },
    timestamp: {
        type: Date,
        default: Date.now
    },
    read: {
        type: Boolean,
        default: false
    }
});

const conversationSchema = new mongoose.Schema({
    participants: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    }],
    messages: [messageSchema],
    lastMessage: {
        type: Date,
        default: Date.now
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Index for faster queries
conversationSchema.index({ participants: 1 });
conversationSchema.index({ lastMessage: -1 });

// Static method to find or create conversation
conversationSchema.statics.findOrCreate = async function (user1Id, user2Id) {
    let conversation = await this.findOne({
        participants: { $all: [user1Id, user2Id] }
    }).populate('participants', 'username email avatar status friendCode');

    if (!conversation) {
        conversation = await this.create({
            participants: [user1Id, user2Id]
        });
        conversation = await conversation.populate('participants', 'username email avatar status friendCode');
    }

    return conversation;
};

// Method to add message
conversationSchema.methods.addMessage = async function (senderId, content, type = 'text') {
    this.messages.push({
        senderId,
        content,
        type
    });
    this.lastMessage = new Date();
    await this.save();
    return this.messages[this.messages.length - 1];
};

// Method to get unread count for a user
conversationSchema.methods.getUnreadCount = function (userId) {
    return this.messages.filter(msg =>
        !msg.read && msg.senderId.toString() !== userId.toString()
    ).length;
};

// Method to mark messages as read
conversationSchema.methods.markAsRead = async function (userId) {
    this.messages.forEach(msg => {
        if (msg.senderId.toString() !== userId.toString()) {
            msg.read = true;
        }
    });
    await this.save();
};

module.exports = mongoose.model('DirectMessage', conversationSchema);
