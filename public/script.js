const socket = io();

// State
let localStream = null;
let mediaRecorder = null;
let mediaSource = new MediaSource();
let sourceBuffer = null;
let queue = [];
let viewerCount = 0;
let isHost = false;
let currentRoomId = null;

// UI Elements
const screens = { landing: document.getElementById('landing'), room: document.getElementById('room') };
const forms = { create: document.getElementById('create-form'), join: document.getElementById('join-form') };
const tabs = { create: document.getElementById('tab-create'), join: document.getElementById('tab-join') };

// Tab Switching
tabs.create.onclick = () => {
    tabs.create.classList.add('active'); tabs.join.classList.remove('active');
    forms.create.classList.add('active'); forms.join.classList.remove('active');
};

tabs.join.onclick = () => {
    tabs.join.classList.add('active'); tabs.create.classList.remove('active');
    forms.join.classList.add('active'); forms.create.classList.remove('active');
};

// Actions
document.getElementById('btn-create').onclick = createRoom;
document.getElementById('btn-join').onclick = joinRoom;
document.getElementById('btn-share').onclick = startBroadcasting;
document.getElementById('btn-stop-share').onclick = stopBroadcasting;
document.getElementById('btn-leave').onclick = () => window.location.reload();

function createRoom() {
    const roomId = document.getElementById('create-room-id').value;
    const password = document.getElementById('create-password').value;
    if (!roomId || !password) return showToast('Please enter Room ID and Password');
    isHost = true;
    currentRoomId = roomId;
    socket.emit('create-room', { roomId, password });
}

function joinRoom() {
    const roomId = document.getElementById('join-room-id').value;
    const password = document.getElementById('join-password').value;
    if (!roomId || !password) return showToast('Please enter Room ID and Password');
    isHost = false;
    currentRoomId = roomId;
    socket.emit('join-room', { roomId, password });
}

// Socket Handlers
function updateViewerCount() {
    document.getElementById('viewer-count').innerText = `${viewerCount} Viewer${viewerCount !== 1 ? 's' : ''}`;
}

socket.on('room-created', (roomId) => {
    showScreen('room');
    document.getElementById('display-room-id').innerText = `Room: ${roomId} (Host)`;
    document.getElementById('btn-share').classList.remove('hidden');
    showToast('Room created! Start broadcasting.', 'success');
});

socket.on('joined-room', ({ roomId }) => {
    showScreen('room');
    document.getElementById('display-room-id').innerText = `Room: ${roomId} (Watching)`;
    setupViewerStream();
    showToast('Joined successfully. Waiting for stream...', 'success');
});

socket.on('error', (msg) => showToast(msg, 'danger'));

// BROADCAST LOGIC (HOST)
async function startBroadcasting() {
    try {
        showToast('Starting...', 'info');
        localStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: 30, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: true
        });

        const localVideo = document.getElementById('local-video');
        localVideo.srcObject = localStream;
        localVideo.classList.remove('hidden');
        document.getElementById('placeholder').classList.add('hidden');
        document.getElementById('btn-share').classList.add('hidden');
        document.getElementById('btn-stop-share').classList.remove('hidden');

        // Find best supported mimeType
        const mimeType = MediaRecorder.isTypeSupported('video/webm; codecs=vp8,opus') 
            ? 'video/webm; codecs=vp8,opus' 
            : 'video/webm';

        mediaRecorder = new MediaRecorder(localStream, {
            mimeType: mimeType,
            videoBitsPerSecond: 2500000 // 2.5 Mbps
        });

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                // Send binary chunk to server
                socket.emit('broadcast-chunk', { roomId: currentRoomId, chunk: event.data });
            }
        };

        mediaRecorder.start(500); // 500ms interval
        showToast('Live Broadcasting to 500+ users...', 'success');
        
        localStream.getVideoTracks()[0].onended = stopBroadcasting;
    } catch (err) {
        showToast('Capture failed: ' + err.message, 'danger');
    }
}

function stopBroadcasting() {
    if (mediaRecorder) mediaRecorder.stop();
    if (localStream) localStream.getTracks().forEach(t => t.stop());
    socket.emit('stop-broadcast', currentRoomId);
    
    document.getElementById('local-video').classList.add('hidden');
    document.getElementById('placeholder').classList.remove('hidden');
    document.getElementById('btn-share').classList.remove('hidden');
    document.getElementById('btn-stop-share').classList.add('hidden');
}

// VIEWER LOGIC (RECEIVER)
function setupViewerStream() {
    const video = document.getElementById('remote-video');
    mediaSource = new MediaSource();
    video.src = URL.createObjectURL(mediaSource);

    mediaSource.addEventListener('sourceopen', () => {
        sourceBuffer = mediaSource.addSourceBuffer('video/webm; codecs="vp8,opus"');
        sourceBuffer.mode = 'sequence';
        
        // Process any chunks already in the queue
        if (queue.length > 0 && !sourceBuffer.updating) {
            sourceBuffer.appendBuffer(queue.shift());
        }

        sourceBuffer.addEventListener('updateend', () => {
            if (queue.length > 0 && !sourceBuffer.updating) {
                sourceBuffer.appendBuffer(queue.shift());
            }
        });
    });
}

socket.on('viewer-count', (count) => {
    viewerCount = count;
    updateViewerCount();
});

socket.on('stream-chunk', (chunk) => {
    document.getElementById('placeholder').classList.add('hidden');
    // Show a small 'Live' indicator if not already visible
    document.getElementById('viewer-count').classList.add('live'); 
    
    if (sourceBuffer && !sourceBuffer.updating) {
        sourceBuffer.appendBuffer(chunk);
    } else {
        queue.push(chunk);
    }
});

socket.on('stream-stopped', () => {
    showToast('Broadcast ended by host', 'info');
    setTimeout(() => window.location.reload(), 3000);
});

socket.on('host-left', () => {
    showToast('Host disconnected', 'danger');
    setTimeout(() => window.location.reload(), 3000);
});

// Helpers
function showScreen(id) {
    Object.values(screens).forEach(s => s.classList.remove('active'));
    screens[id].classList.add('active');
}

function showToast(msg, type = '') {
    const toast = document.getElementById('toast');
    toast.innerText = msg;
    toast.className = `toast ${type}`;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 3000);
}
