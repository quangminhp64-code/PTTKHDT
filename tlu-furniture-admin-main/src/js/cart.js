import { productsData } from './data.js';

const CART_KEY = 'tlu-cart-v1';
const NOTE_KEY = 'tlu-cart-note-v1';
const MAX_QUANTITY = 99;

const formatPrice = (amount) => `${new Intl.NumberFormat('vi-VN').format(amount)}đ`;

const getUnitPrice = (product) => {
    const match = typeof product?.currentPrice === 'string'
        ? product.currentPrice.match(/^([\d,]+)đ$/)
        : null;
    return match ? Number(match[1].replace(/,/g, '')) : null;
};

const readCart = () => {
    const saved = localStorage.getItem(CART_KEY);
    if (!saved) return [];

    let cart;
    try {
        cart = JSON.parse(saved);
    } catch {
        throw new Error('Dữ liệu giỏ hàng bị lỗi. Hãy xóa dữ liệu trang web rồi thử lại.');
    }

    if (!Array.isArray(cart) || cart.some((item) =>
        !item
        || typeof item.productId !== 'string'
        || !Number.isInteger(item.quantity)
        || item.quantity < 1
        || item.quantity > MAX_QUANTITY
        || !productsData[item.productId]
        || !getUnitPrice(productsData[item.productId]))) {
        throw new Error('Giỏ hàng chứa sản phẩm hoặc số lượng không hợp lệ. Vui lòng kiểm tra lại giỏ hàng.');
    }
    return cart;
};

const writeCart = (cart) => {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    updateHeaderCount(cart);
};

const updateHeaderCount = (cart) => {
    const count = cart.reduce((total, item) => total + item.quantity, 0);
    document.querySelectorAll('.cart-badge').forEach((badge) => {
        badge.textContent = String(count);
    });
};

const showGlobalError = (message) => {
    let error = document.getElementById('cart-global-error');
    if (!message) {
        error?.remove();
        return;
    }
    if (!error) {
        error = document.createElement('p');
        error.id = 'cart-global-error';
        error.setAttribute('role', 'alert');
        error.style.cssText = 'max-width:1200px;margin:12px auto;padding:10px 15px;color:#b42318;background:#fff2f0;';
        document.querySelector('main')?.prepend(error);
    }
    if (error) error.textContent = message;
};

const cartMessage = (message, type = 'error') => {
    const element = document.querySelector('.cart-message');
    if (!element) {
        showGlobalError(message);
        return;
    }
    element.textContent = message;
    element.className = `cart-message ${type}`;
    element.hidden = !message;
};

const createElement = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
};

const buildCartItem = (item) => {
    const product = productsData[item.productId];
    const unitPrice = getUnitPrice(product);
    const row = createElement('article', 'cart-item');

    const image = createElement('img', 'cart-item-img');
    image.src = product.mainImg;
    image.alt = product.title;
    row.append(image);

    const details = createElement('div', 'cart-item-details');
    const link = createElement('a', 'cart-item-name', product.title);
    link.href = `/product-detail.html?id=${encodeURIComponent(item.productId)}`;
    details.append(link);

    const prices = createElement('div', 'cart-item-prices');
    prices.append(createElement('strong', '', formatPrice(unitPrice)));
    details.append(prices);

    const quantity = createElement('div', 'quantity-control');
    const decrease = createElement('button', '', '-');
    decrease.type = 'button';
    decrease.dataset.action = 'decrease';
    decrease.setAttribute('aria-label', `Giảm số lượng ${product.title}`);
    const input = createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = String(MAX_QUANTITY);
    input.value = String(item.quantity);
    input.dataset.quantityFor = item.productId;
    input.setAttribute('aria-label', `Số lượng ${product.title}`);
    const increase = createElement('button', '', '+');
    increase.type = 'button';
    increase.dataset.action = 'increase';
    increase.setAttribute('aria-label', `Tăng số lượng ${product.title}`);
    quantity.append(decrease, input, increase);
    details.append(quantity);

    const lineTotal = createElement('div', 'cart-item-total-price', formatPrice(unitPrice * item.quantity));
    const remove = createElement('button', 'remove-cart-btn');
    remove.type = 'button';
    remove.dataset.action = 'remove';
    remove.setAttribute('aria-label', `Xóa ${product.title} khỏi giỏ`);
    remove.innerHTML = '<i class="fas fa-times" aria-hidden="true"></i>';
    row.append(details, lineTotal, remove);
    row.dataset.productId = item.productId;
    return row;
};

const renderCartPage = () => {
    const list = document.getElementById('cart-items-list');
    if (!list) return;

    const cart = readCart();
    const productCount = cart.reduce((total, item) => total + item.quantity, 0);
    const subtotal = cart.reduce((total, item) => total + getUnitPrice(productsData[item.productId]) * item.quantity, 0);
    const countSummary = document.getElementById('cart-count-summary');
    countSummary.textContent = `Có ${productCount} sản phẩm trong giỏ hàng`;
    document.getElementById('cart-total').textContent = formatPrice(subtotal);
    updateHeaderCount(cart);
    list.replaceChildren();

    if (!cart.length) {
        const empty = createElement('p', 'cart-empty-message', 'Giỏ hàng đang trống. Hãy chọn sản phẩm bạn yêu thích.');
        const browse = createElement('a', 'continue-shopping', 'Xem sản phẩm');
        browse.href = '/products.html';
        list.append(empty, browse);
    } else {
        cart.forEach((item) => list.append(buildCartItem(item)));
    }

    const note = document.getElementById('cart-note');
    note.value = localStorage.getItem(NOTE_KEY) || '';
};

const renderCheckoutCart = () => {
    const list = document.getElementById('checkout-cart-items');
    if (!list) return [];

    const cart = readCart();
    const subtotal = cart.reduce((total, item) => total + getUnitPrice(productsData[item.productId]) * item.quantity, 0);
    list.replaceChildren();
    cart.forEach((item) => {
        const product = productsData[item.productId];
        const row = createElement('div', 'cart-mini-item');
        const imageBox = createElement('div', 'mini-img-box');
        const image = createElement('img');
        image.src = product.mainImg;
        image.alt = product.title;
        imageBox.append(image);

        const details = createElement('div', 'mini-details-box');
        details.append(
            createElement('h4', 'mini-p-name', product.title),
            createElement('div', 'mini-p-meta', `Số lượng: ${item.quantity}`),
            createElement('div', 'mini-prices-line', formatPrice(getUnitPrice(product) * item.quantity)),
        );
        row.append(imageBox, details);
        list.append(row);
    });

    document.getElementById('checkout-subtotal').textContent = formatPrice(subtotal);
    document.getElementById('checkout-total').textContent = formatPrice(subtotal);
    updateHeaderCount(cart);
    return cart;
};

const handleCartPage = () => {
    const list = document.getElementById('cart-items-list');
    if (!list) return;

    try {
        renderCartPage();
    } catch (error) {
        cartMessage(error.message);
    }

    list.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-action]');
        if (!button) return;
        const row = button.closest('[data-product-id]');
        const productId = row?.dataset.productId;
        if (!productId) return;

        try {
            const cart = readCart();
            const item = cart.find((entry) => entry.productId === productId);
            if (!item) return;
            if (button.dataset.action === 'remove') {
                writeCart(cart.filter((entry) => entry.productId !== productId));
            } else {
                const delta = button.dataset.action === 'increase' ? 1 : -1;
                const quantity = item.quantity + delta;
                if (quantity > MAX_QUANTITY) {
                    cartMessage(`Mỗi sản phẩm chỉ được đặt tối đa ${MAX_QUANTITY} sản phẩm.`);
                    return;
                }
                if (quantity < 1) {
                    writeCart(cart.filter((entry) => entry.productId !== productId));
                } else {
                    item.quantity = quantity;
                    writeCart(cart);
                }
            }
            cartMessage('');
            renderCartPage();
        } catch (error) {
            cartMessage(error.message);
        }
    });

    list.addEventListener('change', (event) => {
        const input = event.target.closest('[data-quantity-for]');
        if (!input) return;
        const raw = input.value.trim();
        const quantity = Number(raw);
        try {
            const cart = readCart();
            const item = cart.find((entry) => entry.productId === input.dataset.quantityFor);
            if (!item) return;
            if (!/^\d+$/.test(raw) || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
                cartMessage(`Số lượng phải là số nguyên từ 1 đến ${MAX_QUANTITY}.`);
                renderCartPage();
                return;
            }
            item.quantity = quantity;
            writeCart(cart);
            cartMessage('');
            renderCartPage();
        } catch (error) {
            cartMessage(error.message);
        }
    });

    document.getElementById('cart-note').addEventListener('input', (event) => {
        if (event.target.value.length > 500) {
            cartMessage('Ghi chú không được vượt quá 500 ký tự.');
            return;
        }
        try {
            localStorage.setItem(NOTE_KEY, event.target.value);
            cartMessage('');
        } catch {
            cartMessage('Không thể lưu ghi chú. Vui lòng kiểm tra bộ nhớ trình duyệt.');
        }
    });

    document.getElementById('cart-checkout-link').addEventListener('click', (event) => {
        try {
            if (readCart().length) return;
            event.preventDefault();
            cartMessage('Giỏ hàng đang trống. Hãy thêm sản phẩm trước khi thanh toán.');
        } catch (error) {
            event.preventDefault();
            cartMessage(error.message);
        }
    });
};

const checkoutRequest = async (path, options = {}) => {
    let response;
    try {
        response = await fetch(path, {
            credentials: 'same-origin',
            ...options,
            headers: { 'Content-Type': 'application/json', ...options.headers },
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

const showCheckoutMessage = (message, type = 'error') => {
    const element = document.getElementById('checkout-message');
    element.textContent = message;
    element.className = `checkout-message ${type}`;
    element.hidden = !message;
};

const clearCheckoutErrors = (form) => {
    document.querySelectorAll('.checkout-field-error').forEach((element) => {
        element.textContent = '';
        element.hidden = true;
    });
    form.querySelectorAll('[aria-invalid="true"]').forEach((input) => input.removeAttribute('aria-invalid'));
};

const showCheckoutFieldErrors = (form, fields) => {
    Object.entries(fields).forEach(([name, message]) => {
        const input = form.querySelector(`[name="${name}"]`);
        const errorElement = name === 'items'
            ? document.getElementById('checkout-cart-error')
            : document.querySelector(`[data-field-error="${name}"]`) || input?.parentElement.querySelector('.checkout-field-error');
        if (!errorElement) return;
        errorElement.textContent = message;
        errorElement.hidden = false;
        input?.setAttribute('aria-invalid', 'true');
    });
};

const handleCheckoutPage = async () => {
    const form = document.getElementById('main-checkout-processing-form');
    if (!form) return;

    document.querySelector('.checkout-logout')?.addEventListener('click', async (event) => {
        event.preventDefault();
        try {
            await checkoutRequest('/api/auth/logout', { method: 'POST', body: '{}' });
            window.location.assign('/login.html');
        } catch (error) {
            showCheckoutMessage(error.message);
        }
    });

    let cart;
    try {
        cart = renderCheckoutCart();
    } catch (error) {
        document.getElementById('checkout-cart-error').textContent = error.message;
        document.getElementById('checkout-cart-error').hidden = false;
        return;
    }
    if (!cart.length) {
        document.getElementById('checkout-cart-error').textContent = 'Giỏ hàng đang trống. Hãy thêm sản phẩm trước khi thanh toán.';
        document.getElementById('checkout-cart-error').hidden = false;
        document.querySelector('.place-order-submit-btn')?.setAttribute('disabled', '');
        return;
    }

    try {
        const { user } = await checkoutRequest('/api/auth/me');
        document.getElementById('checkout-user-name').textContent = `${user.firstName} ${user.lastName}`;
        document.getElementById('checkout-user-email').textContent = user.email;
        form.elements.fullName.value = `${user.firstName} ${user.lastName}`.trim();
        form.elements.phone.value = user.phone;
    } catch (error) {
        if (error.code === 'UNAUTHENTICATED') {
            window.location.replace('/login.html?next=%2Fcheckout.html');
            return;
        }
        showCheckoutMessage(error.message);
        return;
    }

    const noteField = document.querySelector('[name="note"]');
    noteField.value = localStorage.getItem(NOTE_KEY) || '';
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearCheckoutErrors(form);
        showCheckoutMessage('');
        const data = new FormData(form);
        let currentCart;
        try {
            currentCart = readCart();
        } catch (error) {
            showCheckoutMessage(error.message);
            return;
        }
        const order = {
            fullName: String(data.get('fullName') || '').trim(),
            phone: String(data.get('phone') || '').trim(),
            address: String(data.get('address') || '').trim(),
            region: String(data.get('region') || '').trim(),
            paymentMethod: String(data.get('paymentMethod') || ''),
            note: String(data.get('note') || '').trim(),
            items: currentCart.map(({ productId, quantity }) => ({ productId, quantity })),
        };
        const fields = {};
        if (order.fullName.length < 2) fields.fullName = 'Vui lòng nhập họ tên hợp lệ.';
        if (!/^(\+?84|0)\d{9,10}$/.test(order.phone.replace(/[\s-]/g, ''))) fields.phone = 'Vui lòng nhập số điện thoại hợp lệ.';
        if (order.address.length < 5) fields.address = 'Vui lòng nhập địa chỉ giao hàng chi tiết.';
        if (order.region.length < 2) fields.region = 'Vui lòng nhập tỉnh/thành và quận/huyện.';
        if (!order.paymentMethod) fields.paymentMethod = 'Vui lòng chọn phương thức thanh toán.';
        if (order.note.length > 500) fields.note = 'Ghi chú không được vượt quá 500 ký tự.';
        if (!order.items.length) fields.items = 'Giỏ hàng đang trống.';
        if (Object.keys(fields).length) {
            showCheckoutMessage('Vui lòng kiểm tra lại thông tin đặt hàng.');
            showCheckoutFieldErrors(form, fields);
            return;
        }

        const submitButton = document.querySelector('.place-order-submit-btn');
        if (!submitButton) {
            showCheckoutMessage('Không tìm thấy nút xác nhận đặt hàng trên trang.');
            return;
        }
        submitButton.disabled = true;
        submitButton.textContent = 'Đang tạo đơn hàng...';
        try {
            const { order: createdOrder } = await checkoutRequest('/api/orders', {
                method: 'POST',
                body: JSON.stringify(order),
            });
            let cleanupWarning = '';
            try {
                localStorage.removeItem(CART_KEY);
                localStorage.removeItem(NOTE_KEY);
                updateHeaderCount([]);
                renderCheckoutCart();
            } catch {
                cleanupWarning = ' Đơn đã được tạo nhưng không thể xóa giỏ hàng đã lưu trên trình duyệt.';
            }
            showCheckoutMessage(`Đặt hàng thành công! Mã đơn hàng của bạn: ${createdOrder.id}.${cleanupWarning}`, 'success');
            submitButton.disabled = true;
            submitButton.textContent = 'ĐÃ ĐẶT HÀNG';
        } catch (error) {
            if (error.code === 'UNAUTHENTICATED') {
                window.location.replace('/login.html?next=%2Fcheckout.html');
                return;
            }
            showCheckoutMessage(error.message);
            showCheckoutFieldErrors(form, error.fields || {});
            submitButton.disabled = false;
            submitButton.textContent = 'ĐẶT HÀNG';
        }
    });
};

const handleProductDetail = () => {
    const addButton = document.querySelector('.btn-add-cart');
    if (!addButton) return;

    const quantityInput = document.querySelector('.quantity-selector input');
    const quantityButtons = document.querySelectorAll('.quantity-selector button');
    quantityButtons.forEach((button, index) => {
        button.addEventListener('click', () => {
            const current = Number(quantityInput.value);
            const next = current + (index === 0 ? -1 : 1);
            if (!Number.isInteger(next) || next < 1 || next > MAX_QUANTITY) {
                showGlobalError(`Số lượng cần nằm trong khoảng 1 đến ${MAX_QUANTITY}.`);
                return;
            }
            quantityInput.value = String(next);
            const error = document.getElementById('cart-global-error');
            if (error) error.remove();
        });
    });

    const addItem = (buyNow) => {
        const productId = new URLSearchParams(window.location.search).get('id') || 'sofa-mochi';
        const product = productsData[productId];
        const quantity = Number(quantityInput.value);
        const price = getUnitPrice(product);
        if (!product || !price) {
            showGlobalError('Sản phẩm này chưa có giá bán trực tiếp, vui lòng liên hệ để được tư vấn.');
            return;
        }
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
            showGlobalError(`Số lượng cần là số nguyên từ 1 đến ${MAX_QUANTITY}.`);
            return;
        }
        try {
            const cart = readCart();
            const current = cart.find((item) => item.productId === productId);
            if (current && current.quantity + quantity > MAX_QUANTITY) {
                showGlobalError(`Tổng số lượng của sản phẩm không được vượt quá ${MAX_QUANTITY}.`);
                return;
            }
            if (current) current.quantity += quantity;
            else cart.push({ productId, quantity });
            writeCart(cart);
            if (buyNow) {
                window.location.assign('/cart.html');
                return;
            }
            showGlobalError('');
            let feedback = document.getElementById('cart-add-feedback');
            if (!feedback) {
                feedback = createElement('p');
                feedback.id = 'cart-add-feedback';
                feedback.setAttribute('role', 'status');
                addButton.closest('.action-buttons').after(feedback);
            }
            feedback.textContent = 'Đã thêm sản phẩm vào giỏ hàng.';
            feedback.style.color = '#18794e';
        } catch (error) {
            showGlobalError(error.message);
        }
    };

    addButton.addEventListener('click', () => addItem(false));
    document.querySelector('.btn-buy-now')?.addEventListener('click', () => addItem(true));
};

try {
    updateHeaderCount(readCart());
} catch (error) {
    showGlobalError(error.message);
}
handleCartPage();
handleCheckoutPage();
handleProductDetail();

window.addEventListener('storage', (event) => {
    if (event.key !== CART_KEY) return;
    try {
        updateHeaderCount(readCart());
        if (document.getElementById('cart-items-list')) renderCartPage();
        if (document.getElementById('checkout-cart-items')) renderCheckoutCart();
    } catch (error) {
        showGlobalError(error.message);
    }
});
