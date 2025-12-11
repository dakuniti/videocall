const mongoose = require('mongoose');

const friendSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    friendId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    status: {
        type: String,
        enum: ['pending', 'accepted', 'blocked'],
        default: 'pending'
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    acceptedAt: {
        type: Date
    }
});

// Compound index to prevent duplicate friend requests
friendSchema.index({ userId: 1, friendId: 1 }, { unique: true });

// Static method to find all friends
friendSchema.statics.getFriends = async function (userId) {
    return await this.find({
        $or: [
            { userId: userId, status: 'accepted' },
            { friendId: userId, status: 'accepted' }
        ]
    }).populate('userId friendId', 'username email avatar status friendCode');
};

// Static method to find pending requests
friendSchema.statics.getPendingRequests = async function (userId) {
    return await this.find({
        friendId: userId,
        status: 'pending'
    }).populate('userId', 'username email avatar friendCode');
};

// Static method to check if friendship exists
friendSchema.statics.areFriends = async function (userId1, userId2) {
    const friendship = await this.findOne({
        $or: [
            { userId: userId1, friendId: userId2, status: 'accepted' },
            { userId: userId2, friendId: userId1, status: 'accepted' }
        ]
    });
    return !!friendship;
};

module.exports = mongoose.model('Friend', friendSchema);
