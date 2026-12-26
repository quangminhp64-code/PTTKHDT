const apiRequest = async (path, options = {}) => {
    let response;
    try {
        response = await fetch(path, {
            credentials: 'same-origin',
            ...options,
            headers: {
                'Content-Type': 'application/json',
                ...options.headers,
            },
        });
    } catch {
        throw new Error('Không thể kết nối máy chủ. Hãy kiểm tra backend đang chạy và thử lại.');
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error('Máy chủ trả về dữ liệu không hợp lệ. Vui lòng thử lại sau.');
    }

    if (!response.ok) {
        const error = new Error(payload?.error?.message || 'Yêu cầu không thành công.');
        error.code = payload?.error?.code;
        error.fields = payload?.error?.fields || {};
        throw error;
    }
    return payload;
};

const setMessage = (form, message, type = 'error') => {
    const messageElement = form.querySelector('.auth-message');
    if (!messageElement) return;
    messageElement.textContent = message;
    messageElement.className = `auth-message ${type}`;
    messageElement.hidden = !message;
};

const clearFormErrors = (form) => {
    form.querySelectorAll('.field-error').forEach((element) => {
        element.textContent = '';
        element.hidden = true;
    });
    form.querySelectorAll('[aria-invalid="true"]').forEach((input) => {
        input.removeAttribute('aria-invalid');
        input.closest('.login-form-group, .register-form-group')?.classList.remove('invalid');
    });
};

const showFieldErrors = (form, fields) => {
    Object.entries(fields).forEach(([name, message]) => {
        const input = form.querySelector(`[name="${name}"]`);
        if (!input) return;
        const errorElement = input.parentElement.querySelector('.field-error');
        if (errorElement) {
            errorElement.textContent = message;
            errorElement.hidden = false;
        }
        input.setAttribute('aria-invalid', 'true');
        input.closest('.login-form-group, .register-form-group')?.classList.add('invalid');
    });
};

const setSubmitting = (form, isSubmitting, idleText) => {
    const button = form.querySelector('button[type="submit"]');
    if (!button) return;
    button.disabled = isSubmitting;
    button.textContent = isSubmitting ? 'Đang xử lý...' : idleText;
};

const loginForm = document.getElementById('tlu-login-form');
if (loginForm) {
    if (new URLSearchParams(window.location.search).has('required')) {
        setMessage(loginForm, 'Vui lòng đăng nhập để xem thông tin tài khoản.');
    }

    loginForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormErrors(loginForm);
        setMessage(loginForm, '');

        const formData = new FormData(loginForm);
        setSubmitting(loginForm, true, 'ĐĂNG NHẬP');
        try {
            await apiRequest('/api/auth/login', {
                method: 'POST',
                body: JSON.stringify({
                    identifier: formData.get('identifier'),
                    password: formData.get('password'),
                }),
            });
            const requestedNext = new URLSearchParams(window.location.search).get('next');
            const next = requestedNext === '/checkout.html' ? requestedNext : '/profile.html';
            window.location.assign(next);
        } catch (error) {
            setMessage(loginForm, error.message);
            showFieldErrors(loginForm, error.fields || {});
        } finally {
            setSubmitting(loginForm, false, 'ĐĂNG NHẬP');
        }
    });
}

const registerForm = document.getElementById('tlu-register-form');
if (registerForm) {
    registerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFormErrors(registerForm);
        setMessage(registerForm, '');

        const formData = new FormData(registerForm);
        setSubmitting(registerForm, true, 'ĐĂNG KÝ');
        try {
            await apiRequest('/api/auth/register', {
                method: 'POST',
                body: JSON.stringify({
                    firstName: formData.get('firstName'),
                    lastName: formData.get('lastName'),
                    phone: formData.get('phone'),
                    email: formData.get('email'),
                    password: formData.get('password'),
                    termsAccepted: formData.has('termsAccepted'),
                }),
            });
            setMessage(registerForm, 'Đăng ký thành công. Bạn có thể đăng nhập bằng email hoặc số điện thoại.', 'success');
            registerForm.reset();
        } catch (error) {
            setMessage(registerForm, error.message);
            showFieldErrors(registerForm, error.fields || {});
        } finally {
            setSubmitting(registerForm, false, 'ĐĂNG KÝ');
        }
    });
}

const profileMessage = document.getElementById('profile-auth-message');
if (profileMessage) {
    apiRequest('/api/auth/me')
        .then(({ user }) => {
            document.getElementById('profile-email').value = user.email;
            document.getElementById('profile-first-name').value = user.firstName;
            document.getElementById('profile-last-name').value = user.lastName;
        })
        .catch((error) => {
            if (error.code === 'UNAUTHENTICATED') {
                window.location.replace('/login.html?required=1');
                return;
            }
            profileMessage.textContent = error.message;
            profileMessage.hidden = false;
        });

    document.querySelector('.auth-logout')?.addEventListener('click', async (event) => {
        event.preventDefault();
        try {
            await apiRequest('/api/auth/logout', { method: 'POST', body: '{}' });
            window.location.assign('/login.html');
        } catch (error) {
            profileMessage.textContent = error.message;
            profileMessage.hidden = false;
        }
    });
}
