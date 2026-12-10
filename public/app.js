const state = {
  accessToken: null,
  user: null,
  searchParams: {
    checkIn: offsetDate(7),
    checkOut: offsetDate(9),
    guests: 2,
    rooms: 1
  },
  activeBookingForPayment: null
};

function offsetDate(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  return d.toISOString().slice(0, 10);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'success') {
  const area = document.getElementById('toastArea');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  area.prepend(el);
  setTimeout(() => el.remove(), 5000);
}

async function apiFetch(path, options = {}, retryRefresh = true) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.accessToken) {
    headers.Authorization = `Bearer ${state.accessToken}`;
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: 'include'
  });

  if (res.status === 401 && retryRefresh && !path.startsWith('/auth/')) {
    const refreshed = await trySilentRefresh();
    if (refreshed) {
      return apiFetch(path, options, false);
    }
  }

  const payload = await res.json().catch(() => ({ success: false, error: { message: 'Invalid server response' } }));
  if (!res.ok || !payload.success) {
    const msg = payload?.error?.message || `Request failed (${res.status})`;
    const err = new Error(msg);
    err.code = payload?.error?.code;
    err.status = res.status;
    throw err;
  }
  return payload;
}

async function trySilentRefresh() {
  if (sessionStorage.getItem('stayease_has_session') !== '1') {
    return false;
  }
  try {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include'
    });
    if (!res.ok) {
      sessionStorage.removeItem('stayease_has_session');
      return false;
    }
    const payload = await res.json();
    if (!payload.success || !payload.data?.accessToken) {
      sessionStorage.removeItem('stayease_has_session');
      return false;
    }
    state.accessToken = payload.data.accessToken;
    const me = await apiFetch('/auth/me', {}, false);
    state.user = me.data;
    updateAuthUi();
    return true;
  } catch {
    return false;
  }
}

function updateAuthUi() {
  const controls = document.getElementById('authControls');
  const tabBookings = document.getElementById('tabBookings');
  const tabManager = document.getElementById('tabManager');
  const tabAdmin = document.getElementById('tabAdmin');
  const tabNotif = document.getElementById('tabNotifications');

  if (!state.user) {
    controls.innerHTML = `<button class="btn btn-outline" id="openAuthBtn">Sign In / Register</button>`;
    document.getElementById('openAuthBtn').addEventListener('click', () => openModal('authModal'));
    tabBookings.classList.add('hidden');
    tabManager.classList.add('hidden');
    tabAdmin.classList.add('hidden');
    tabNotif.classList.add('hidden');
    switchTab('explore');
    return;
  }

  controls.innerHTML = `
    <span class="muted">${escapeHtml(state.user.fullName)} (<strong class="pill">${escapeHtml(state.user.role)}</strong>)</span>
    <button class="btn btn-outline btn-sm" id="logoutBtn">Logout</button>
  `;
  document.getElementById('logoutBtn').addEventListener('click', handleLogout);

  tabNotif.classList.remove('hidden');
  tabBookings.classList.toggle('hidden', state.user.role !== 'CUSTOMER');
  tabManager.classList.toggle('hidden', state.user.role !== 'HOTEL_MANAGER');
  tabAdmin.classList.toggle('hidden', state.user.role !== 'ADMIN');
  loadUnreadNotificationsCount();
}

async function handleLogout() {
  try {
    await apiFetch('/auth/logout', { method: 'POST' }, false);
  } catch {
    // ignore
  }
  state.accessToken = null;
  state.user = null;
  sessionStorage.removeItem('stayease_has_session');
  updateAuthUi();
  showToast('Logged out successfully.');
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-view').forEach((v) => v.classList.add('hidden'));
  document.getElementById(`view-${tabName}`)?.classList.remove('hidden');
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });

  if (tabName === 'bookings') loadMyBookings();
  if (tabName === 'manager') loadManagerPortal();
  if (tabName === 'admin') loadAdminConsole();
  if (tabName === 'notifications') loadNotifications();
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}
function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

async function searchHotels() {
  const city = document.getElementById('searchCity').value.trim();
  const checkIn = document.getElementById('searchCheckIn').value;
  const checkOut = document.getElementById('searchCheckOut').value;
  const guests = Number(document.getElementById('searchGuests').value || 1);
  const rooms = Number(document.getElementById('searchRooms').value || 1);
  const sortBy = document.getElementById('searchSort').value;

  state.searchParams = { checkIn, checkOut, guests, rooms };

  const qs = new URLSearchParams({
    ...(city ? { city } : {}),
    checkIn,
    checkOut,
    guests: String(guests),
    rooms: String(rooms),
    sortBy,
    limit: '20'
  });

  try {
    const res = await apiFetch(`/hotels?${qs.toString()}`);
    renderHotels(res.data, res.meta?.pagination);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderHotels(hotels, pagination) {
  const meta = document.getElementById('hotelsResultsMeta');
  const grid = document.getElementById('hotelsGrid');
  meta.textContent = `Showing ${hotels.length} available hotel(s) (${pagination?.totalItems ?? hotels.length} total) for ${state.searchParams.checkIn} → ${state.searchParams.checkOut}`;

  if (hotels.length === 0) {
    grid.innerHTML = `<div class="panel muted">No available hotels matched your criteria. Try different dates or city.</div>`;
    return;
  }

  grid.innerHTML = hotels
    .map(
      (h) => `
    <article class="card">
      <div class="hotel-banner">
        <div class="row-between">
          <span class="pill">${escapeHtml(h.city)}, ${escapeHtml(h.country)}</span>
          <span class="pill">${'★'.repeat(h.starRating)}</span>
        </div>
        <div>
          <strong>${escapeHtml(h.name)}</strong>
        </div>
      </div>
      <p class="muted">Rating: <strong>${Number(h.avgRating).toFixed(2)}</strong> (${h.reviewCount} reviews)</p>
      <p class="muted">${h.amenities.map((a) => escapeHtml(a.name)).join(' • ') || 'Standard amenities'}</p>
      <div class="card-footer">
        <div>
          <span class="muted">From</span>
          <div class="price-tag">$${escapeHtml(h.startingNightlyPrice)} / night</div>
        </div>
        <button class="btn btn-primary btn-sm" data-view-hotel="${escapeHtml(h.id)}">View Rooms</button>
      </div>
    </article>`
    )
    .join('');
}

async function openHotelDetails(hotelId) {
  const { checkIn, checkOut, guests, rooms } = state.searchParams;
  const qs = new URLSearchParams({ checkIn, checkOut, guests: String(guests), rooms: String(rooms) });
  try {
    const res = await apiFetch(`/hotels/${hotelId}?${qs.toString()}`);
    const h = res.data;
    document.getElementById('modalHotelName').textContent = `${h.name} — ${h.city}`;
    const body = document.getElementById('modalHotelBody');
    body.innerHTML = `
      <p>${escapeHtml(h.description)}</p>
      <p class="muted">${escapeHtml(h.addressLine)}, ${escapeHtml(h.city)}, ${escapeHtml(h.country)} • Check-in ${escapeHtml(h.checkInTime)} / Check-out ${escapeHtml(h.checkOutTime)}</p>
      <h4>Available Room Types (${escapeHtml(checkIn)} → ${escapeHtml(checkOut)})</h4>
      <div class="stack-list">
        ${
          h.roomTypes.length === 0
            ? '<p class="muted">No active room types listed.</p>'
            : h.roomTypes
                .map((rt) => {
                  const avail = rt.availability;
                  const canBook = avail ? avail.available : true;
                  return `
              <div class="list-item">
                <div>
                  <strong>${escapeHtml(rt.name)}</strong> <span class="muted">(Max ${rt.maxGuests} guests/room)</span>
                  <div class="muted">${escapeHtml(rt.description)}</div>
                  <div class="muted">${
                    avail
                      ? `${avail.minAvailableRooms} rooms left • ${avail.nights} night(s) • Total: <strong>$${escapeHtml(avail.totalAmount)}</strong>`
                      : `Base price: $${escapeHtml(rt.basePrice)}/night`
                  }</div>
                </div>
                <button class="btn btn-primary btn-sm"
                  data-book-hotel="${escapeHtml(h.id)}"
                  data-book-room="${escapeHtml(rt.id)}"
                  ${!canBook ? 'disabled' : ''}>
                  ${canBook ? `Reserve ${rooms} Room(s)` : 'Unavailable'}
                </button>
              </div>`;
                })
                .join('')
        }
      </div>
    `;
    openModal('hotelModal');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function createBookingAndOpenCheckout(hotelId, roomTypeId) {
  if (!state.user) {
    closeModal('hotelModal');
    openModal('authModal');
    showToast('Please sign in as a Customer to book rooms.', 'error');
    return;
  }
  if (state.user.role !== 'CUSTOMER') {
    showToast('Only CUSTOMER accounts can place reservations.', 'error');
    return;
  }

  try {
    const idempotencyKey = crypto.randomUUID();
    const res = await apiFetch('/bookings', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        hotelId,
        roomTypeId,
        checkIn: state.searchParams.checkIn,
        checkOut: state.searchParams.checkOut,
        quantity: state.searchParams.rooms,
        guestsCount: state.searchParams.guests
      })
    });

    closeModal('hotelModal');
    state.activeBookingForPayment = res.data;
    renderPaymentModal(res.data);
    openModal('paymentModal');
    showToast(`Hold ${res.data.bookingReference} created (expires in 15 min).`);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderPaymentModal(booking) {
  const body = document.getElementById('paymentModalBody');
  body.innerHTML = `
    <p><strong>Booking Ref:</strong> ${escapeHtml(booking.bookingReference)}</p>
    <p><strong>Stay:</strong> ${escapeHtml(booking.checkIn)} → ${escapeHtml(booking.checkOut)} (${booking.nights} night(s))</p>
    <p><strong>Authoritative Server Total:</strong> <span class="price-tag">${escapeHtml(booking.currency)} ${escapeHtml(booking.totalAmount)}</span></p>
    <p class="muted">Hold expires at: ${new Date(booking.expiresAt).toLocaleTimeString()}</p>
    <div class="field">
      <label for="payMethod">Simulated Payment Method</label>
      <select id="payMethod">
        <option value="SIMULATED_CARD">Simulated Card</option>
        <option value="SIMULATED_UPI">Simulated UPI</option>
        <option value="SIMULATED_NETBANKING">Simulated NetBanking</option>
      </select>
    </div>
    <div class="row-between" style="margin-top: 14px;">
      <button class="btn btn-success" id="paySuccessBtn">Pay &amp; Confirm (Success)</button>
      <button class="btn btn-danger" id="payFailBtn">Simulate Failure</button>
    </div>
  `;

  document.getElementById('paySuccessBtn').addEventListener('click', () => executeSimulatedPayment('SUCCESS'));
  document.getElementById('payFailBtn').addEventListener('click', () => executeSimulatedPayment('FAILED'));
}

async function executeSimulatedPayment(outcome) {
  const booking = state.activeBookingForPayment;
  if (!booking) return;
  const method = document.getElementById('payMethod').value;

  try {
    const initRes = await apiFetch('/payments/initiate', {
      method: 'POST',
      headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ bookingId: booking.id, method })
    });

    const verifyRes = await apiFetch(`/payments/${initRes.data.id}/verify`, {
      method: 'POST',
      body: JSON.stringify({
        outcome,
        failureReason: outcome === 'FAILED' ? 'Simulated insufficient funds' : null
      })
    });

    closeModal('paymentModal');
    showToast(`Payment confirmed (${verifyRes.data.payment.providerTxId})! Booking ${verifyRes.data.booking.bookingReference} is CONFIRMED.`);
    switchTab('bookings');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadMyBookings() {
  const list = document.getElementById('myBookingsList');
  try {
    const res = await apiFetch('/bookings?limit=20');
    if (res.data.length === 0) {
      list.innerHTML = '<div class="panel muted">You have no bookings yet.</div>';
      return;
    }

    list.innerHTML = res.data
      .map((b) => {
        const canPay = b.status === 'PENDING_PAYMENT';
        const canCancel = b.status === 'PENDING_PAYMENT' || b.status === 'CONFIRMED';
        const canReview = b.status === 'COMPLETED';
        return `
        <div class="list-item">
          <div>
            <strong>${escapeHtml(b.bookingReference)}</strong> — ${escapeHtml(b.hotel?.name || '')}
            <span class="pill pill-status-${escapeHtml(b.status)}">${escapeHtml(b.status)}</span>
            <div class="muted">${escapeHtml(b.checkIn)} → ${escapeHtml(b.checkOut)} • ${b.guestsCount} guest(s) • Total: <strong>${escapeHtml(b.currency)} ${escapeHtml(b.totalAmount)}</strong></div>
          </div>
          <div class="demo-actions">
            ${canPay ? `<button class="btn btn-primary btn-sm" data-pay-booking="${escapeHtml(b.id)}">Complete Payment</button>` : ''}
            ${canCancel ? `<button class="btn btn-danger btn-sm" data-cancel-booking="${escapeHtml(b.id)}">Cancel &amp; Refund</button>` : ''}
            ${canReview ? `<button class="btn btn-outline btn-sm" data-review-booking="${escapeHtml(b.id)}">Leave Review</button>` : ''}
          </div>
        </div>`;
      })
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadManagerPortal() {
  try {
    const [hotelsRes, bookingsRes, analyticsRes] = await Promise.all([
      apiFetch('/manager/hotels'),
      apiFetch('/manager/bookings?limit=20'),
      apiFetch('/manager/analytics')
    ]);

    const a = analyticsRes.data;
    document.getElementById('managerAnalyticsGrid').innerHTML = `
      <div class="kpi-box"><div class="kpi-label">Managed Hotels</div><div class="kpi-value">${a.managedHotelsCount}</div></div>
      <div class="kpi-box"><div class="kpi-label">Total Bookings</div><div class="kpi-value">${a.totalBookings}</div></div>
      <div class="kpi-box"><div class="kpi-label">Confirmed Revenue</div><div class="kpi-value">$${escapeHtml(a.confirmedRevenue)}</div></div>
      <div class="kpi-box"><div class="kpi-label">Occupancy Rate</div><div class="kpi-value">${a.occupancyPercent}%</div></div>
    `;

    const select = document.getElementById('mrHotelId');
    select.innerHTML = hotelsRes.data
      .map((h) => `<option value="${escapeHtml(h.id)}">${escapeHtml(h.name)} (${escapeHtml(h.status)})</option>`)
      .join('');

    document.getElementById('managerHotelsList').innerHTML = hotelsRes.data
      .map(
        (h) => `
      <div class="list-item">
        <div>
          <strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.city)})
          <span class="pill pill-status-${escapeHtml(h.status)}">${escapeHtml(h.status)}</span>
          <div class="muted">Room Types: ${h.roomTypes.map((r) => `${escapeHtml(r.name)} ($${escapeHtml(r.basePrice)}, ${r.totalRooms} rooms)`).join(', ') || 'None'}</div>
        </div>
      </div>`
      )
      .join('');

    document.getElementById('managerBookingsList').innerHTML =
      bookingsRes.data.length === 0
        ? '<p class="muted">No reservations yet.</p>'
        : bookingsRes.data
            .map(
              (b) => `
          <div class="list-item">
            <div>
              <strong>${escapeHtml(b.bookingReference)}</strong> — ${escapeHtml(b.hotel.name)}
              <span class="pill pill-status-${escapeHtml(b.status)}">${escapeHtml(b.status)}</span>
              <div class="muted">Guest: ${escapeHtml(b.guest.fullName)} • ${escapeHtml(b.checkIn)} → ${escapeHtml(b.checkOut)} • $${escapeHtml(b.totalAmount)}</div>
            </div>
            ${
              b.status === 'CONFIRMED'
                ? `<button class="btn btn-outline btn-sm" data-complete-booking="${escapeHtml(b.id)}">Mark Completed</button>`
                : ''
            }
          </div>`
            )
            .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadAdminConsole() {
  try {
    const [analyticsRes, hotelsRes, usersRes] = await Promise.all([
      apiFetch('/admin/analytics'),
      apiFetch('/admin/hotels?limit=20'),
      apiFetch('/admin/users?limit=20')
    ]);

    const a = analyticsRes.data;
    document.getElementById('adminAnalyticsGrid').innerHTML = `
      <div class="kpi-box"><div class="kpi-label">Active Hotels</div><div class="kpi-value">${a.hotelsByStatus.ACTIVE ?? 0}</div></div>
      <div class="kpi-box"><div class="kpi-label">Pending Approval</div><div class="kpi-value">${a.hotelsByStatus.PENDING_APPROVAL ?? 0}</div></div>
      <div class="kpi-box"><div class="kpi-label">Gross Paid Volume</div><div class="kpi-value">$${escapeHtml(a.payments.grossConfirmedVolume)}</div></div>
      <div class="kpi-box"><div class="kpi-label">Refunded Volume</div><div class="kpi-value">$${escapeHtml(a.payments.refundedVolume)}</div></div>
    `;

    document.getElementById('adminHotelsList').innerHTML = hotelsRes.data
      .map(
        (h) => `
      <div class="list-item">
        <div>
          <strong>${escapeHtml(h.name)}</strong> (${escapeHtml(h.city)})
          <span class="pill pill-status-${escapeHtml(h.status)}">${escapeHtml(h.status)}</span>
          <div class="muted">Manager: ${escapeHtml(h.manager.fullName)} (${escapeHtml(h.manager.email)})</div>
        </div>
        <div class="demo-actions">
          ${h.status !== 'ACTIVE' ? `<button class="btn btn-success btn-sm" data-admin-hotel-status="${escapeHtml(h.id)}" data-status="ACTIVE">Approve</button>` : ''}
          ${h.status === 'ACTIVE' ? `<button class="btn btn-danger btn-sm" data-admin-hotel-status="${escapeHtml(h.id)}" data-status="SUSPENDED">Suspend</button>` : ''}
        </div>
      </div>`
      )
      .join('');

    document.getElementById('adminUsersList').innerHTML = usersRes.data
      .map(
        (u) => `
      <div class="list-item">
        <div>
          <strong>${escapeHtml(u.fullName)}</strong> (${escapeHtml(u.email)})
          <span class="pill">${escapeHtml(u.role)}</span>
          <span class="muted">${u.isActive ? 'Active' : 'Suspended'}</span>
        </div>
      </div>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadUnreadNotificationsCount() {
  if (!state.user) return;
  try {
    const res = await apiFetch('/notifications?unreadOnly=true&limit=1');
    const count = res.meta?.pagination?.totalItems ?? 0;
    const badge = document.getElementById('notifBadge');
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
  } catch {
    // ignore
  }
}

async function loadNotifications() {
  const list = document.getElementById('notificationsList');
  try {
    const res = await apiFetch('/notifications?limit=20');
    if (res.data.length === 0) {
      list.innerHTML = '<div class="panel muted">No notifications yet.</div>';
      return;
    }
    list.innerHTML = res.data
      .map(
        (n) => `
      <div class="list-item">
        <div>
          <strong>${escapeHtml(n.title)}</strong> ${n.isRead ? '' : '<span class="pill">Unread</span>'}
          <div class="muted">${escapeHtml(n.message)}</div>
        </div>
        ${!n.isRead ? `<button class="btn btn-outline btn-sm" data-read-notif="${escapeHtml(n.id)}">Mark Read</button>` : ''}
      </div>`
      )
      .join('');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function wireEventListeners() {
  document.getElementById('navTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-btn');
    if (btn?.dataset.tab) switchTab(btn.dataset.tab);
  });

  document.getElementById('openAuthBtn')?.addEventListener('click', () => openModal('authModal'));
  document.getElementById('closeAuthModalBtn').addEventListener('click', () => closeModal('authModal'));
  document.getElementById('closeHotelModalBtn').addEventListener('click', () => closeModal('hotelModal'));
  document.getElementById('closePaymentModalBtn').addEventListener('click', () => closeModal('paymentModal'));

  document.querySelectorAll('[data-demo-email]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await apiFetch('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: btn.dataset.demoEmail, password: 'StayEase!2026' })
        });
        state.accessToken = res.data.accessToken;
        state.user = res.data.user;
        sessionStorage.setItem('stayease_has_session', '1');
        updateAuthUi();
        closeModal('authModal');
        showToast(`Signed in as ${res.data.user.fullName} (${res.data.user.role}).`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('loginEmail').value,
          password: document.getElementById('loginPassword').value
        })
      });
      state.accessToken = res.data.accessToken;
      state.user = res.data.user;
      sessionStorage.setItem('stayease_has_session', '1');
      updateAuthUi();
      closeModal('authModal');
      showToast(`Welcome back, ${res.data.user.fullName}!`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: document.getElementById('regFullName').value,
          email: document.getElementById('regEmail').value,
          password: document.getElementById('regPassword').value
        })
      });
      state.accessToken = res.data.accessToken;
      state.user = res.data.user;
      sessionStorage.setItem('stayease_has_session', '1');
      updateAuthUi();
      closeModal('authModal');
      showToast(`Account created! Welcome, ${res.data.user.fullName}.`);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    searchHotels();
  });

  document.getElementById('hotelsGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view-hotel]');
    if (btn) openHotelDetails(btn.dataset.viewHotel);
  });

  document.getElementById('modalHotelBody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-book-room]');
    if (btn) createBookingAndOpenCheckout(btn.dataset.bookHotel, btn.dataset.bookRoom);
  });

  document.getElementById('myBookingsList').addEventListener('click', async (e) => {
    const payBtn = e.target.closest('[data-pay-booking]');
    if (payBtn) {
      try {
        const res = await apiFetch(`/bookings/${payBtn.dataset.payBooking}`);
        state.activeBookingForPayment = res.data;
        renderPaymentModal(res.data);
        openModal('paymentModal');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    const cancelBtn = e.target.closest('[data-cancel-booking]');
    if (cancelBtn) {
      try {
        const res = await apiFetch(`/bookings/${cancelBtn.dataset.cancelBooking}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason: 'Cancelled via StayEase UI' })
        });
        showToast(`Booking ${res.data.booking.bookingReference} cancelled${res.data.refund ? ' & refunded' : ''}.`);
        loadMyBookings();
        loadUnreadNotificationsCount();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }

    const reviewBtn = e.target.closest('[data-review-booking]');
    if (reviewBtn) {
      const rating = window.prompt('Rate your stay (1-5):', '5');
      if (!rating) return;
      const comment = window.prompt('Short review comment:', 'Great stay and smooth check-in!');
      try {
        await apiFetch(`/bookings/${reviewBtn.dataset.reviewBooking}/reviews`, {
          method: 'POST',
          body: JSON.stringify({ rating: Number(rating), comment: comment || undefined })
        });
        showToast('Thank you! Your verified review has been published.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  document.getElementById('createHotelForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/hotels', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('mhName').value,
          city: document.getElementById('mhCity').value,
          country: document.getElementById('mhCountry').value,
          addressLine: document.getElementById('mhAddress').value,
          starRating: Number(document.getElementById('mhStars').value),
          description: document.getElementById('mhDesc').value
        })
      });
      e.target.reset();
      showToast('Hotel submitted for Admin approval.');
      loadManagerPortal();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('createRoomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const hotelId = document.getElementById('mrHotelId').value;
    try {
      await apiFetch(`/hotels/${hotelId}/rooms`, {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('mrName').value,
          maxGuests: Number(document.getElementById('mrMaxGuests').value),
          totalRooms: Number(document.getElementById('mrTotalRooms').value),
          basePrice: Number(document.getElementById('mrBasePrice').value),
          description: document.getElementById('mrDesc').value
        })
      });
      e.target.reset();
      showToast('Room type added successfully.');
      loadManagerPortal();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('managerBookingsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-complete-booking]');
    if (!btn) return;
    try {
      await apiFetch(`/manager/bookings/${btn.dataset.completeBooking}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'COMPLETED' })
      });
      showToast('Booking marked COMPLETED.');
      loadManagerPortal();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('adminHotelsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-admin-hotel-status]');
    if (!btn) return;
    try {
      await apiFetch(`/admin/hotels/${btn.dataset.adminHotelStatus}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: btn.dataset.status })
      });
      showToast(`Hotel updated to ${btn.dataset.status}.`);
      loadAdminConsole();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('notificationsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-read-notif]');
    if (!btn) return;
    try {
      await apiFetch(`/notifications/${btn.dataset.readNotif}/read`, { method: 'PATCH' });
      loadNotifications();
      loadUnreadNotificationsCount();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('refreshBookingsBtn').addEventListener('click', loadMyBookings);
  document.getElementById('refreshManagerBtn').addEventListener('click', loadManagerPortal);
  document.getElementById('refreshAdminBtn').addEventListener('click', loadAdminConsole);
  document.getElementById('refreshNotifBtn').addEventListener('click', loadNotifications);
}

async function init() {
  document.getElementById('searchCheckIn').value = state.searchParams.checkIn;
  document.getElementById('searchCheckOut').value = state.searchParams.checkOut;
  wireEventListeners();
  await trySilentRefresh();
  await searchHotels();
}

init();
