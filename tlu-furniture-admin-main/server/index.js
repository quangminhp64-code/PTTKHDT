import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { productsData } from '../src/js/data.js';

const scrypt = promisify(scryptCallback);
const SESSION_COOKIE = 'tlu_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24;
const DATA_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), 'data');
const DEFAULT_USERS_FILE = join(DATA_DIRECTORY, 'users.json');
const DEFAULT_ORDERS_FILE = join(DATA_DIRECTORY, 'orders.json');
const PAYMENT_METHODS = new Set(['bank_transfer', 'card_on_delivery', 'vnpay', 'momo', 'vcb_qr']);

class ApiError extends Error {
    constructor(status, code, message, fields) {
        super(message);
        this.status = status;
        this.code = code;
        this.fields = fields;
    }
}

function sendJson(response, status, data, headers = {}) {
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        ...headers,
    });
    response.end(JSON.stringify(data));
}

async function readJsonBody(request) {
    if (!request.headers['content-type']?.toLowerCase().includes('application/json')) {
        throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Yêu cầu phải gửi dữ liệu JSON.');
    }

    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
        size += chunk.length;
        if (size > 16 * 1024) {
            throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Dữ liệu gửi lên quá lớn.');
        }
        chunks.push(chunk);
    }

    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
        throw new ApiError(400, 'INVALID_JSON', 'Dữ liệu gửi lên không phải JSON hợp lệ.');
    }
}

function requireObject(body, expectedKeys, booleanKeys = []) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new ApiError(400, 'INVALID_BODY', 'Cấu trúc dữ liệu không hợp lệ.');
    }

    const unexpectedKeys = Object.keys(body).filter((key) => !expectedKeys.includes(key));
    if (unexpectedKeys.length) {
        throw new ApiError(400, 'INVALID_BODY', 'Cấu trúc dữ liệu không hợp lệ.');
    }

    const fields = {};
    for (const key of expectedKeys) {
        const expectedType = booleanKeys.includes(key) ? 'boolean' : 'string';
        if (typeof body[key] !== expectedType) {
            fields[key] = `Trường này phải có kiểu dữ liệu ${expectedType === 'boolean' ? 'đúng/sai' : 'chuỗi ký tự'}.`;
        }
    }
    if (Object.keys(fields).length) {
        throw new ApiError(400, 'INVALID_BODY', 'Vui lòng kiểm tra lại cấu trúc thông tin.', fields);
    }

    return body;
}

function normalizeEmail(email) {
    return email.trim().toLowerCase();
}

function normalizePhone(phone) {
    const digits = phone.trim().replace(/[^\d+]/g, '');
    return digits.startsWith('+84') ? `0${digits.slice(3)}` : digits;
}

function validateRegistration(body) {
    const data = requireObject(body, ['firstName', 'lastName', 'phone', 'email', 'password', 'termsAccepted'], ['termsAccepted']);
    const fields = {};
    const firstName = data.firstName.trim();
    const lastName = data.lastName.trim();
    const email = normalizeEmail(data.email);
    const phone = normalizePhone(data.phone);

    if (!firstName || firstName.length > 80) fields.firstName = 'Họ không được để trống và tối đa 80 ký tự.';
    if (!lastName || lastName.length > 80) fields.lastName = 'Tên không được để trống và tối đa 80 ký tự.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        fields.email = 'Email không đúng định dạng.';
    }
    if (!/^0\d{9,10}$/.test(phone)) fields.phone = 'Số điện thoại cần có 10 hoặc 11 chữ số hợp lệ.';
    if (data.password.length < 8 || data.password.length > 128) {
        fields.password = 'Mật khẩu cần dài từ 8 đến 128 ký tự.';
    }
    if (!data.termsAccepted) fields.termsAccepted = 'Bạn cần đồng ý với điều khoản và chính sách bảo mật.';

    if (Object.keys(fields).length) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Thông tin đăng ký chưa hợp lệ.', fields);
    }

    return { firstName, lastName, phone, email, password: data.password };
}

function validateLogin(body) {
    const data = requireObject(body, ['identifier', 'password']);
    const identifier = data.identifier.trim();
    const fields = {};
    if (!identifier || identifier.length > 254) fields.identifier = 'Vui lòng nhập email hoặc số điện thoại hợp lệ.';
    if (!data.password || data.password.length > 128) fields.password = 'Vui lòng nhập mật khẩu hợp lệ.';

    if (Object.keys(fields).length) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Thông tin đăng nhập chưa hợp lệ.', fields);
    }
    return { identifier, password: data.password };
}

function priceFor(product) {
    const match = typeof product?.currentPrice === 'string'
        ? product.currentPrice.match(/^([\d,]+)đ$/)
        : null;
    if (!match) return null;
    const price = Number(match[1].replace(/,/g, ''));
    return Number.isSafeInteger(price) && price > 0 ? price : null;
}

function validateOrder(body) {
    const expectedKeys = ['fullName', 'phone', 'address', 'region', 'paymentMethod', 'note', 'items'];
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new ApiError(400, 'INVALID_BODY', 'Cấu trúc đơn hàng không hợp lệ.');
    }
    if (Object.keys(body).some((key) => !expectedKeys.includes(key))) {
        throw new ApiError(400, 'INVALID_BODY', 'Cấu trúc đơn hàng không hợp lệ.');
    }

    const fields = {};
    for (const key of expectedKeys.filter((item) => item !== 'items')) {
        if (typeof body[key] !== 'string') fields[key] = 'Trường này phải là chuỗi ký tự.';
    }
    if (!Array.isArray(body.items)) fields.items = 'Danh sách sản phẩm không hợp lệ.';
    if (Object.keys(fields).length) {
        throw new ApiError(400, 'INVALID_BODY', 'Vui lòng kiểm tra lại cấu trúc đơn hàng.', fields);
    }

    const fullName = body.fullName.trim();
    const phone = normalizePhone(body.phone);
    const address = body.address.trim();
    const region = body.region.trim();
    const note = body.note.trim();
    if (fullName.length < 2 || fullName.length > 120) fields.fullName = 'Họ tên cần có từ 2 đến 120 ký tự.';
    if (!/^0\d{9,10}$/.test(phone)) fields.phone = 'Số điện thoại cần có 10 hoặc 11 chữ số hợp lệ.';
    if (address.length < 5 || address.length > 200) fields.address = 'Địa chỉ cần có từ 5 đến 200 ký tự.';
    if (region.length < 2 || region.length > 120) fields.region = 'Tỉnh/thành, quận/huyện cần có từ 2 đến 120 ký tự.';
    if (!PAYMENT_METHODS.has(body.paymentMethod)) fields.paymentMethod = 'Vui lòng chọn phương thức thanh toán hợp lệ.';
    if (note.length > 500) fields.note = 'Ghi chú không được vượt quá 500 ký tự.';
    if (body.items.length < 1 || body.items.length > 50) fields.items = 'Đơn hàng cần có từ 1 đến 50 sản phẩm.';

    const seenProductIds = new Set();
    const items = [];
    if (body.items.length <= 50) {
        body.items.forEach((item, index) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)
                || Object.keys(item).some((key) => !['productId', 'quantity'].includes(key))
                || typeof item.productId !== 'string'
                || !Number.isInteger(item.quantity)) {
                fields.items = `Thông tin sản phẩm thứ ${index + 1} không hợp lệ.`;
                return;
            }
            if (item.quantity < 1 || item.quantity > 99) {
                fields.items = `Số lượng sản phẩm thứ ${index + 1} phải từ 1 đến 99.`;
                return;
            }
            const product = productsData[item.productId];
            const unitPrice = priceFor(product);
            if (!product || !unitPrice) {
                fields.items = `Sản phẩm thứ ${index + 1} không tồn tại hoặc chưa có giá bán.`;
                return;
            }
            if (seenProductIds.has(item.productId)) {
                fields.items = 'Danh sách sản phẩm có mục bị trùng.';
                return;
            }
            seenProductIds.add(item.productId);
            items.push({
                productId: item.productId,
                title: product.title,
                image: product.mainImg,
                unitPrice,
                quantity: item.quantity,
                lineTotal: unitPrice * item.quantity,
            });
        });
    }

    const total = items.reduce((sum, item) => sum + item.lineTotal, 0);
    if (!Number.isSafeInteger(total)) fields.items = 'Tổng giá trị đơn hàng vượt giới hạn cho phép.';
    if (Object.keys(fields).length) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Thông tin đặt hàng chưa hợp lệ.', fields);
    }
    return { fullName, phone, address, region, paymentMethod: body.paymentMethod, note, items, total };
}

async function readUsers(usersFile) {
    try {
        const users = JSON.parse(await readFile(usersFile, 'utf8'));
        if (!Array.isArray(users)) {
            throw new Error('User store must contain a JSON array.');
        }
        return users;
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }
}

async function readOrders(ordersFile) {
    try {
        const orders = JSON.parse(await readFile(ordersFile, 'utf8'));
        if (!Array.isArray(orders)) {
            throw new Error('Order store must contain a JSON array.');
        }
        return orders;
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }
}

async function writeUsers(usersFile, users) {
    await mkdir(dirname(usersFile), { recursive: true });
    await writeFile(usersFile, `${JSON.stringify(users, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

async function writeOrders(ordersFile, orders) {
    await mkdir(dirname(ordersFile), { recursive: true });
    await writeFile(ordersFile, `${JSON.stringify(orders, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
    const derivedKey = await scrypt(password, salt, 64);
    return { salt, hash: derivedKey.toString('hex') };
}

async function verifyPassword(password, user) {
    const { hash } = await hashPassword(password, user.salt);
    const expected = Buffer.from(user.passwordHash, 'hex');
    const actual = Buffer.from(hash, 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function publicUser(user) {
    return {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        phone: user.phone,
    };
}

function getCookie(request, name) {
    const cookieHeader = request.headers.cookie || '';
    const item = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
    return item ? item.slice(name.length + 1) : '';
}

function sessionCookie(value, maxAge) {
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

export function createAuthServer({ usersFile = DEFAULT_USERS_FILE, ordersFile = DEFAULT_ORDERS_FILE } = {}) {
    const sessions = new Map();
    let writeQueue = Promise.resolve();

    const serializeWrite = (operation) => {
        const result = writeQueue.then(operation);
        writeQueue = result.catch(() => {});
        return result;
    };

    return createServer(async (request, response) => {
        try {
            const url = new URL(request.url, 'http://localhost');

            if (request.method === 'POST' && url.pathname === '/api/auth/register') {
                const registration = validateRegistration(await readJsonBody(request));
                const user = await serializeWrite(async () => {
                    const users = await readUsers(usersFile);
                    if (users.some((item) => item.email === registration.email || item.phone === registration.phone)) {
                        throw new ApiError(409, 'ACCOUNT_EXISTS', 'Email hoặc số điện thoại đã được đăng ký.');
                    }

                    const credentials = await hashPassword(registration.password);
                    const newUser = {
                        id: randomBytes(16).toString('hex'),
                        firstName: registration.firstName,
                        lastName: registration.lastName,
                        phone: registration.phone,
                        email: registration.email,
                        salt: credentials.salt,
                        passwordHash: credentials.hash,
                    };
                    users.push(newUser);
                    await writeUsers(usersFile, users);
                    return newUser;
                });
                sendJson(response, 201, { user: publicUser(user) });
                return;
            }

            if (request.method === 'POST' && url.pathname === '/api/auth/login') {
                const { identifier, password } = validateLogin(await readJsonBody(request));
                const users = await readUsers(usersFile);
                const normalizedEmail = normalizeEmail(identifier);
                const normalizedPhone = normalizePhone(identifier);
                const user = users.find((item) => item.email === normalizedEmail || item.phone === normalizedPhone);

                if (!user || !(await verifyPassword(password, user))) {
                    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email/số điện thoại hoặc mật khẩu không chính xác.');
                }

                const token = randomBytes(32).toString('hex');
                sessions.set(token, { userId: user.id, expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000 });
                sendJson(response, 200, { user: publicUser(user) }, {
                    'Set-Cookie': sessionCookie(token, SESSION_TTL_SECONDS),
                });
                return;
            }

            if (request.method === 'GET' && url.pathname === '/api/auth/me') {
                const token = getCookie(request, SESSION_COOKIE);
                const session = sessions.get(token);
                if (!session || session.expiresAt <= Date.now()) {
                    sessions.delete(token);
                    throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập để tiếp tục.');
                }
                const user = (await readUsers(usersFile)).find((item) => item.id === session.userId);
                if (!user) {
                    sessions.delete(token);
                    throw new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không còn hợp lệ.');
                }
                sendJson(response, 200, { user: publicUser(user) });
                return;
            }

            if (request.method === 'POST' && url.pathname === '/api/auth/logout') {
                sessions.delete(getCookie(request, SESSION_COOKIE));
                sendJson(response, 200, { message: 'Đã đăng xuất.' }, {
                    'Set-Cookie': sessionCookie('', 0),
                });
                return;
            }

            if ((request.method === 'POST' || request.method === 'GET') && url.pathname.startsWith('/api/orders')) {
                const token = getCookie(request, SESSION_COOKIE);
                const session = sessions.get(token);
                if (!session || session.expiresAt <= Date.now()) {
                    sessions.delete(token);
                    throw new ApiError(401, 'UNAUTHENTICATED', 'Vui lòng đăng nhập để đặt hàng.');
                }

                const user = (await readUsers(usersFile)).find((item) => item.id === session.userId);
                if (!user) {
                    sessions.delete(token);
                    throw new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không còn hợp lệ.');
                }

                if (request.method === 'POST' && url.pathname === '/api/orders') {
                    const orderData = validateOrder(await readJsonBody(request));
                    const order = await serializeWrite(async () => {
                        const orders = await readOrders(ordersFile);
                        const newOrder = {
                            id: `TLU-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`,
                            userId: user.id,
                            status: 'pending',
                            createdAt: new Date().toISOString(),
                            ...orderData,
                        };
                        orders.push(newOrder);
                        await writeOrders(ordersFile, orders);
                        return newOrder;
                    });
                    sendJson(response, 201, { order });
                    return;
                }

                if (request.method === 'GET' && url.pathname === '/api/orders') {
                    const orders = (await readOrders(ordersFile))
                        .filter((order) => order.userId === user.id)
                        .map(({ userId, ...order }) => order);
                    sendJson(response, 200, { orders });
                    return;
                }
            }

            sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Không tìm thấy API được yêu cầu.' } });
        } catch (error) {
            if (error instanceof ApiError) {
                const details = { code: error.code, message: error.message };
                if (error.fields) details.fields = error.fields;
                sendJson(response, error.status, { error: details });
                return;
            }

            console.error('Auth API error:', error);
            sendJson(response, 500, {
                error: { code: 'INTERNAL_ERROR', message: 'Máy chủ gặp sự cố. Vui lòng thử lại sau.' },
            });
        }
    });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT || 3001);
    const server = createAuthServer();
    server.listen(port, '127.0.0.1', () => {
        console.log(`TLU auth API is listening at http://127.0.0.1:${port}`);
    });
}
