import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createAuthServer } from './index.js';

let server;
let baseUrl;
let temporaryDirectory;
let usersFile;
let ordersFile;

before(async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'tlu-auth-test-'));
    usersFile = join(temporaryDirectory, 'users.json');
    ordersFile = join(temporaryDirectory, 'orders.json');
    server = createAuthServer({ usersFile, ordersFile });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
});

const request = (path, body, options = {}) => fetch(`${baseUrl}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...options,
    headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...options.headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

test('rejects malformed registration and login payloads with actionable errors', async () => {
    const invalidRegistration = await request('/api/auth/register', {
        firstName: 'An',
        lastName: 'Nguyen',
        phone: '123',
        email: 'not-an-email',
        password: 'short',
        termsAccepted: true,
    });
    assert.equal(invalidRegistration.status, 400);
    const registrationError = await invalidRegistration.json();
    assert.equal(registrationError.error.code, 'VALIDATION_ERROR');
    assert.ok(registrationError.error.fields.email);
    assert.ok(registrationError.error.fields.phone);
    assert.ok(registrationError.error.fields.password);

    const unacceptedTerms = await request('/api/auth/register', {
        firstName: 'An',
        lastName: 'Nguyen',
        phone: '0901234567',
        email: 'person@example.com',
        password: 'correct-horse-42',
        termsAccepted: false,
    });
    assert.equal(unacceptedTerms.status, 400);
    assert.ok((await unacceptedTerms.json()).error.fields.termsAccepted);

    const malformedLogin = await request('/api/auth/login', { identifier: 42, password: 'password' });
    assert.equal(malformedLogin.status, 400);
    assert.equal((await malformedLogin.json()).error.code, 'INVALID_BODY');

    const extraProperty = await request('/api/auth/login', {
        identifier: 'person@example.com',
        password: 'password',
        isAdmin: true,
    });
    assert.equal(extraProperty.status, 400);
    assert.equal((await extraProperty.json()).error.code, 'INVALID_BODY');
});

test('registers users, rejects incorrect credentials, and manages authenticated sessions', async () => {
    const registration = await request('/api/auth/register', {
        firstName: 'An',
        lastName: 'Nguyen',
        phone: '+84901234567',
        email: '  person@example.com ',
        password: 'correct-horse-42',
        termsAccepted: true,
    });
    assert.equal(registration.status, 201);
    assert.equal((await registration.json()).user.email, 'person@example.com');

    const storedUsers = JSON.parse(await readFile(usersFile, 'utf8'));
    assert.equal(storedUsers.length, 1);
    assert.equal(storedUsers[0].phone, '0901234567');
    assert.equal(storedUsers[0].passwordHash.includes('correct-horse-42'), false);

    const duplicate = await request('/api/auth/register', {
        firstName: 'Other',
        lastName: 'User',
        phone: '0901234567',
        email: 'other@example.com',
        password: 'correct-horse-42',
        termsAccepted: true,
    });
    assert.equal(duplicate.status, 409);

    const wrongPassword = await request('/api/auth/login', {
        identifier: 'person@example.com',
        password: 'incorrect-password',
    });
    assert.equal(wrongPassword.status, 401);

    const login = await request('/api/auth/login', {
        identifier: '0901234567',
        password: 'correct-horse-42',
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const sessionCookie = cookie.split(';', 1)[0];
    const currentUser = await request('/api/auth/me', undefined, {
        headers: { Cookie: sessionCookie },
    });
    assert.equal(currentUser.status, 200);
    assert.equal((await currentUser.json()).user.firstName, 'An');

    const logout = await request('/api/auth/logout', {}, {
        method: 'POST',
        headers: { Cookie: sessionCookie },
    });
    assert.equal(logout.status, 200);

    const expiredSession = await request('/api/auth/me', undefined, {
        headers: { Cookie: sessionCookie },
    });
    assert.equal(expiredSession.status, 401);
});

test('validates orders, calculates trusted prices, and returns only the current user orders', async () => {
    const registration = await request('/api/auth/register', {
        firstName: 'Binh',
        lastName: 'Tran',
        phone: '0912345678',
        email: 'orders@example.com',
        password: 'secure-password-42',
        termsAccepted: true,
    });
    assert.equal(registration.status, 201);

    const unauthenticated = await request('/api/orders', {
        fullName: 'Binh Tran',
        phone: '0912345678',
        address: '12 Nguyen Trai',
        region: 'Ha Noi',
        paymentMethod: 'bank_transfer',
        note: '',
        items: [{ productId: 'sofa-mochi', quantity: 1 }],
    });
    assert.equal(unauthenticated.status, 401);

    const login = await request('/api/auth/login', {
        identifier: 'orders@example.com',
        password: 'secure-password-42',
    });
    const cookie = login.headers.get('set-cookie').split(';', 1)[0];
    const authOptions = { headers: { Cookie: cookie } };
    const invalidOrder = await request('/api/orders', {
        fullName: 'Binh Tran',
        phone: '0912345678',
        address: '12 Nguyen Trai',
        region: 'Ha Noi',
        paymentMethod: 'cash',
        note: '',
        items: [{ productId: 'sofa-mochi', quantity: 100 }],
    }, authOptions);
    assert.equal(invalidOrder.status, 400);
    const invalidOrderBody = await invalidOrder.json();
    assert.equal(invalidOrderBody.error.code, 'VALIDATION_ERROR');
    assert.ok(invalidOrderBody.error.fields.paymentMethod);
    assert.ok(invalidOrderBody.error.fields.items);

    const validOrder = await request('/api/orders', {
        fullName: 'Binh Tran',
        phone: '0912345678',
        address: '12 Nguyen Trai',
        region: 'Ha Noi',
        paymentMethod: 'bank_transfer',
        note: 'Giao buoi sang',
        items: [{ productId: 'sofa-mochi', quantity: 2 }],
    }, authOptions);
    assert.equal(validOrder.status, 201);
    const order = (await validOrder.json()).order;
    assert.match(order.id, /^TLU-/);
    assert.equal(order.total, 19980000);
    assert.equal(order.items[0].unitPrice, 9990000);
    assert.equal(order.items[0].quantity, 2);

    const savedOrders = JSON.parse(await readFile(ordersFile, 'utf8'));
    assert.equal(savedOrders.length, 1);
    const ownOrders = await request('/api/orders', undefined, authOptions);
    assert.equal(ownOrders.status, 200);
    assert.equal((await ownOrders.json()).orders.length, 1);
});
