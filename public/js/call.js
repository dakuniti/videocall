// Get room ID from URL
const urlParams = new URLSearchParams(window.location.search);
const roomId = urlParams.get('room');
const user = JSON.parse(localStorage.getItem('user') || '{}');
const token = localStorage.getItem('token');

if (!roomId || !user.id || !token) {
    window.location.href = '/app.html';
}

// Display room ID
document.getElementById('roomIdDisplay').textContent = roomId;

// Socket.IO connection
const socket = io(window.location.origin);

// WebRTC Configuration
const configuration = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

// State
let localStream = null;
let screenStream = null;
let peerConnections = new Map();
let isMuted = false;
let isCameraOff = false;
let isScreenSharing = false;

// DOM Elements
const localVideo = document.getElementById('localVideo');
const videoGrid = document.getElementById('videoGrid');
const localLabel = document.getElementById('localLabel');
const participantCount = document.getElementById('participantCount');
const chatSidebar = document.getElementById('chatSidebar');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');

// ==================== MEDIA SETUP ====================

async function setupLocalStream() {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 1280 },
                height: { ideal: 720 }
            },
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });

        localVideo.srcObject = localStream;
        console.log('✅ Local stream setup complete');

        // Join room after stream is ready
        socket.emit('join-room', {
            roomId,
            userId: user.id,
            username: user.username
        });

    } catch (error) {
        console.error('❌ Failed to get local stream:', error);
        alert('カメラとマイクへのアクセスが必要です');
        window.location.href = '/app.html';
    }
}

// ==================== PEER CONNECTION ====================

function createPeerConnection(socketId, username) {
    const pc = new RTCPeerConnection(configuration);

    // Add local stream tracks
    if (localStream) {
        localStream.getTracks().forEach(track => {
            pc.addTrack(track, localStream);
        });
    }

    // Handle ICE candidates
    pc.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('ice-candidate', {
                candidate: event.candidate,
                to: socketId
            });
        }
    };

    // Handle incoming tracks
    pc.ontrack = (event) => {
        console.log('📹 Received remote track from', username);

        let videoWrapper = document.getElementById(`video-${socketId}`);

        if (!videoWrapper) {
            videoWrapper = document.createElement('div');
            videoWrapper.className = 'video-wrapper';
            videoWrapper.id = `video-${socketId}`;

            const video = document.createElement('video');
            video.autoplay = true;
            video.playsinline = true;
            video.srcObject = event.streams[0];

            const label = document.createElement('div');
            label.className = 'video-label';
            label.textContent = username;

            videoWrapper.appendChild(video);
            videoWrapper.appendChild(label);
            videoGrid.appendChild(videoWrapper);
        } else {
            const video = videoWrapper.querySelector('video');
            if (video) {
                video.srcObject = event.streams[0];
            }
        }

        updateParticipantCount();
    };

    // Handle connection state
    pc.onconnectionstatechange = () => {
        console.log(`Connection state with ${username}:`, pc.connectionState);

        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
            removeParticipant(socketId);
        }
    };

    peerConnections.set(socketId, { pc, username });
    return pc;
}

async function createOffer(socketId, username) {
    const pc = createPeerConnection(socketId, username);

    try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        socket.emit('offer', {
            offer,
            to: socketId
        });
    } catch (error) {
        console.error('Failed to create offer:', error);
    }
}

async function handleOffer(offer, from, username) {
    const pc = createPeerConnection(from, username);

    try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        socket.emit('answer', {
            answer,
            to: from
        });
    } catch (error) {
        console.error('Failed to handle offer:', error);
    }
}

async function handleAnswer(answer, from) {
    const connection = peerConnections.get(from);
    if (connection) {
        try {
            await connection.pc.setRemoteDescription(new RTCSessionDescription(answer));
        } catch (error) {
            console.error('Failed to handle answer:', error);
        }
    }
}

async function handleIceCandidate(candidate, from) {
    const connection = peerConnections.get(from);
    if (connection) {
        try {
            await connection.pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (error) {
            console.error('Failed to add ICE candidate:', error);
        }
    }
}

function removeParticipant(socketId) {
    const connection = peerConnections.get(socketId);
    if (connection) {
        connection.pc.close();
        peerConnections.delete(socketId);
    }

    const videoWrapper = document.getElementById(`video-${socketId}`);
    if (videoWrapper) {
        videoWrapper.remove();
    }

    updateParticipantCount();
}

function updateParticipantCount() {
    const count = peerConnections.size + 1; // +1 for local user
    participantCount.textContent = `👥 ${count}`;
}

// ==================== SOCKET EVENTS ====================

socket.on('existing-participants', (participants) => {
    console.log('👥 Existing participants:', participants);
    participants.forEach(participant => {
        createOffer(participant.socketId, participant.username);
    });
});

socket.on('user-joined', ({ socketId, username }) => {
    console.log('👋 User joined:', username);
    // The new user will send us an offer
});

socket.on('offer', async ({ offer, from }) => {
    console.log('📨 Received offer from', from);
    // Get username from existing connection or use socket ID
    const username = peerConnections.get(from)?.username || 'User';
    await handleOffer(offer, from, username);
});

socket.on('answer', async ({ answer, from }) => {
    console.log('📨 Received answer from', from);
    await handleAnswer(answer, from);
});

socket.on('ice-candidate', async ({ candidate, from }) => {
    await handleIceCandidate(candidate, from);
});

socket.on('user-left', ({ socketId, username }) => {
    console.log('👋 User left:', username);
    removeParticipant(socketId);
});

socket.on('chat-message', ({ username, message, timestamp }) => {
    addChatMessage(username, message, timestamp);
});

// ==================== CONTROLS ====================

// Toggle Microphone
document.getElementById('toggleMic').addEventListener('click', () => {
    if (localStream) {
        const audioTrack = localStream.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            isMuted = !audioTrack.enabled;

            const btn = document.getElementById('toggleMic');
            btn.textContent = isMuted ? '🔇' : '🎤';
            btn.classList.toggle('active', !isMuted);

            if (isMuted) {
                localLabel.classList.add('muted');
            } else {
                localLabel.classList.remove('muted');
            }
        }
    }
});

// Toggle Camera
document.getElementById('toggleCamera').addEventListener('click', () => {
    if (localStream) {
        const videoTrack = localStream.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.enabled = !videoTrack.enabled;
            isCameraOff = !videoTrack.enabled;

            const btn = document.getElementById('toggleCamera');
            btn.textContent = isCameraOff ? '📹❌' : '📹';
            btn.classList.toggle('active', !isCameraOff);
        }
    }
});

// Screen Share
document.getElementById('toggleScreenShare').addEventListener('click', async () => {
    if (!isScreenSharing) {
        try {
            screenStream = await navigator.mediaDevices.getDisplayMedia({
                video: { cursor: 'always' },
                audio: false
            });

            const screenTrack = screenStream.getVideoTracks()[0];

            // Replace video track in all peer connections
            peerConnections.forEach(({ pc }) => {
                const sender = pc.getSenders().find(s => s.track?.kind === 'video');
                if (sender) {
                    sender.replaceTrack(screenTrack);
                }
            });

            // Update local video
            localVideo.srcObject = screenStream;
            isScreenSharing = true;

            const btn = document.getElementById('toggleScreenShare');
            btn.classList.add('active');

            // Handle screen share stop
            screenTrack.onended = () => {
                stopScreenShare();
            };

        } catch (error) {
            console.error('Screen share failed:', error);
        }
    } else {
        stopScreenShare();
    }
});

function stopScreenShare() {
    if (screenStream) {
        screenStream.getTracks().forEach(track => track.stop());
        screenStream = null;
    }

    // Restore camera
    if (localStream) {
        const videoTrack = localStream.getVideoTracks()[0];

        peerConnections.forEach(({ pc }) => {
            const sender = pc.getSenders().find(s => s.track?.kind === 'video');
            if (sender) {
                sender.replaceTrack(videoTrack);
            }
        });

        localVideo.srcObject = localStream;
    }

    isScreenSharing = false;
    const btn = document.getElementById('toggleScreenShare');
    btn.classList.remove('active');
}

// Toggle Chat
document.getElementById('toggleChat').addEventListener('click', () => {
    chatSidebar.classList.toggle('active');
});

document.getElementById('closeChat').addEventListener('click', () => {
    chatSidebar.classList.remove('active');
});

// Send Chat Message
function sendChatMessage() {
    const message = chatInput.value.trim();
    if (message) {
        socket.emit('chat-message', {
            roomId,
            message,
            username: user.username
        });
        chatInput.value = '';
    }
}

document.getElementById('sendMessage').addEventListener('click', sendChatMessage);
chatInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        sendChatMessage();
    }
});

function addChatMessage(username, message, timestamp) {
    const messageEl = document.createElement('div');
    messageEl.className = 'chat-message';

    const time = new Date(timestamp).toLocaleTimeString('ja-JP', {
        hour: '2-digit',
        minute: '2-digit'
    });

    messageEl.innerHTML = `
    <div class="username">${username}</div>
    <div class="message">${message}</div>
    <div class="timestamp">${time}</div>
  `;

    chatMessages.appendChild(messageEl);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// Hangup
document.getElementById('hangupBtn').addEventListener('click', () => {
    if (confirm('通話を終了しますか?')) {
        hangup();
    }
});

function hangup() {
    // Close all peer connections
    peerConnections.forEach(({ pc }) => pc.close());
    peerConnections.clear();

    // Stop local stream
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
    }

    if (screenStream) {
        screenStream.getTracks().forEach(track => track.stop());
    }

    // Disconnect socket
    socket.disconnect();

    // Redirect to app
    window.location.href = '/app.html';
}

// Copy Room ID
document.getElementById('copyRoomId').addEventListener('click', () => {
    navigator.clipboard.writeText(roomId).then(() => {
        const btn = document.getElementById('copyRoomId');
        btn.textContent = '✅';
        setTimeout(() => {
            btn.textContent = '📋';
        }, 2000);
    });
});

// Handle page unload
window.addEventListener('beforeunload', () => {
    hangup();
});

// Initialize
setupLocalStream();
