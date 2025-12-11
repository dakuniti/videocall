const API_URL = window.location.origin;

// Modal Management
const modals = {
    login: document.getElementById('loginModal'),
    register: document.getElementById('registerModal')
};

// Open modal
function openModal(modalName) {
    if (modals[modalName]) {
        modals[modalName].classList.add('active');
    }
}

// Close modal
function closeModal(modalName) {
    if (modals[modalName]) {
        modals[modalName].classList.remove('active');
    }
}

// Close modal on background click
Object.values(modals).forEach(modal => {
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.classList.remove('active');
        }
    });
});

// Close buttons
document.querySelectorAll('.close-modal').forEach(btn => {
    btn.addEventListener('click', () => {
        const modalId = btn.getAttribute('data-modal');
        closeModal(modalId.replace('Modal', ''));
    });
});

// Button event listeners
document.getElementById('loginBtn')?.addEventListener('click', () => openModal('login'));
document.getElementById('registerBtn')?.addEventListener('click', () => openModal('register'));
document.getElementById('getStartedBtn')?.addEventListener('click', () => openModal('register'));
document.getElementById('switchToRegister')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeModal('login');
    openModal('register');
});
document.getElementById('switchToLogin')?.addEventListener('click', (e) => {
    e.preventDefault();
    closeModal('register');
    openModal('login');
});

// Scroll to features
document.getElementById('learnMoreBtn')?.addEventListener('click', () => {
    document.querySelector('.features').scrollIntoView({ behavior: 'smooth' });
});

// Show error message
function showError(elementId, message) {
    const errorEl = document.getElementById(elementId);
    if (errorEl) {
        errorEl.textContent = message;
        errorEl.classList.add('active');
        setTimeout(() => {
            errorEl.classList.remove('active');
        }, 5000);
    }
}

// Login Form
document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;

    submitBtn.innerHTML = '<span class="spinner"></span>ログイン中...';
    submitBtn.disabled = true;

    try {
        const response = await fetch(`${API_URL}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'ログインに失敗しました');
        }

        // Save token and user data
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));

        // Redirect to app
        window.location.href = '/app.html';

    } catch (error) {
        showError('loginError', error.message);
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
    }
});

// Register Form
document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    const username = document.getElementById('registerUsername').value;
    const email = document.getElementById('registerEmail').value;
    const password = document.getElementById('registerPassword').value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;

    submitBtn.innerHTML = '<span class="spinner"></span>登録中...';
    submitBtn.disabled = true;

    try {
        const response = await fetch(`${API_URL}/api/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, email, password })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || '登録に失敗しました');
        }

        // Save token and user data
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));

        // Redirect to app
        window.location.href = '/app.html';

    } catch (error) {
        showError('registerError', error.message);
        submitBtn.textContent = originalText;
        submitBtn.disabled = false;
    }
});
