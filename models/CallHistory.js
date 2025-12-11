const mongoose = require('mongoose');

const callHistorySchema = new mongoose.Schema({
    roomId: {
        type: String,
        required: true
    },
    participants: [{
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User'
        },
        username: String,
        joinedAt: Date,
        leftAt: Date
    }],
    callType: {
        type: String,
        enum: ['video', 'audio'],
        default: 'video'
    },
    startedAt: {
        type: Date,
        default: Date.now
    },
    endedAt: {
        type: Date
    },
    duration: {
        type: Number, // in seconds
        default: 0
    }
});

// Calculate duration before saving
callHistorySchema.pre('save', function (next) {
    if (this.endedAt && this.startedAt) {
        this.duration = Math.floor((this.endedAt - this.startedAt) / 1000);
    }
    next();
});

module.exports = mongoose.model('CallHistory', callHistorySchema);
