/* Kanban App - Frontend JavaScript */
(function() {
    'use strict';

    const API_BASE = '/api';
    let token = localStorage.getItem('kanban_token');
    let currentUser = null;
    let currentView = 'auth'; // auth, dashboard, board
    let currentProject = null;
    let projects = [];
    let notifications = [];
    let unreadCount = 0;
    let draggedCard = null;
    let refreshInterval = null;

    // --- API Helper ---
    async function api(endpoint, options = {}) {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;

        const res = await fetch(`${API_BASE}${endpoint}`, {
            ...options,
            headers: { ...headers, ...options.headers }
        });

        if (res.status === 401) {
            logout();
            throw new Error('Sesion expirada');
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Error en la solicitud');
        return data;
    }

    // --- DOM Helper ---
    function $(selector) { return document.querySelector(selector); }
    function $$(selector) { return document.querySelectorAll(selector); }

    function el(html) {
        const div = document.createElement('div');
        div.innerHTML = html.trim();
        return div.firstElementChild;
    }

    function showToast(message, type = 'info') {
        let container = $('.toast-container');
        if (!container) {
            container = el('<div class="toast-container"></div>');
            document.body.appendChild(container);
        }
        const toast = el(`<div class="toast ${type}">${message}</div>`);
        container.appendChild(toast);
        setTimeout(() => toast.remove(), 3000);
    }

    // --- Auth ---
    async function login(email, password) {
        try {
            const data = await api('/auth/login', {
                method: 'POST',
                body: JSON.stringify({ email, password })
            });
            token = data.token;
            currentUser = data.user;
            localStorage.setItem('kanban_token', token);
            localStorage.setItem('kanban_user', JSON.stringify(currentUser));
            await enterApp();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    async function register(nombre, email, password) {
        try {
            const data = await api('/auth/register', {
                method: 'POST',
                body: JSON.stringify({ nombre, email, password })
            });
            token = data.token;
            currentUser = data.user;
            localStorage.setItem('kanban_token', token);
            localStorage.setItem('kanban_user', JSON.stringify(currentUser));
            showToast('¡Registro exitoso!', 'success');
            await enterApp();
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    function logout() {
        token = null;
        currentUser = null;
        localStorage.removeItem('kanban_token');
        localStorage.removeItem('kanban_user');
        if (refreshInterval) clearInterval(refreshInterval);
        currentView = 'auth';
        render();
    }

    async function checkAuth() {
        if (!token) return false;
        try {
            currentUser = await api('/auth/me');
            localStorage.setItem('kanban_user', JSON.stringify(currentUser));
            return true;
        } catch {
            logout();
            return false;
        }
    }

    // --- App Entry ---
    async function enterApp() {
        currentView = 'dashboard';
        render();
        loadDashboard();
        startPeriodicRefresh();
    }

    function startPeriodicRefresh() {
        if (refreshInterval) clearInterval(refreshInterval);
        refreshInterval = setInterval(() => {
            if (currentView === 'board' && currentProject) {
                loadProject(currentProject.id);
            }
            updateNotificationCount();
        }, 30000);
    }

    // --- Dashboard ---
    async function loadDashboard() {
        try {
            const stats = await api('/dashboard/stats');
            projects = await api('/projects');
            unreadCount = stats.unread_notifications;
            renderDashboard(stats);
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    function renderDashboard(stats) {
        const main = $('#main-content');
        const priorityHtml = Object.entries(stats.priority_breakdown || {}).map(([k, v]) =>
            `<span class="priority-badge priority-${k}" style="margin-right:6px">${k}: ${v}</span>`
        ).join('');

        main.innerHTML = `
            <div class="dashboard-grid">
                <div class="stat-card">
                    <div class="stat-value">${stats.total_projects}</div>
                    <div class="stat-label">Proyectos</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value">${stats.my_cards}</div>
                    <div class="stat-label">Mis Tareas</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value">${stats.completed_cards}</div>
                    <div class="stat-label">Completadas</div>
                </div>
                <div class="stat-card">
                    <div class="stat-value" style="color:${stats.overdue_cards > 0 ? 'var(--danger)' : ''}">${stats.overdue_cards}</div>
                    <div class="stat-label">Vencidas</div>
                </div>
            </div>
            ${priorityHtml ? `<div class="card-detail-section" style="margin-bottom:20px"><h5>Por Prioridad</h5>${priorityHtml}</div>` : ''}
            <div class="section-title">
                <span>Mis Proyectos</span>
                <button class="btn btn-primary btn-sm" id="btn-new-project">+ Nuevo</button>
            </div>
            <div class="project-list" id="project-list">
                ${projects.length === 0 ? '<div class="empty-state"><div class="icon">📋</div><p>No tienes proyectos aun</p></div>' : ''}
            </div>
        `;

        const projectList = $('#project-list');
        projects.forEach(p => {
            const completed = p.completed_cards || 0;
            const total = p.total_cards || 0;
            const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
            const card = el(`
                <div class="project-card" data-id="${p.id}">
                    <div class="project-color" style="background:${p.color}"></div>
                    <h3>${escapeHtml(p.nombre)}</h3>
                    <p>${escapeHtml(p.descripcion || '')}</p>
                    <div class="project-meta">
                        <span>${completed}/${total} tareas</span>
                        <span>${pct}%</span>
                    </div>
                </div>
            `);
            card.addEventListener('click', () => openProject(p.id));
            projectList.appendChild(card);
        });

        $('#btn-new-project')?.addEventListener('click', showNewProjectModal);
    }

    // --- Board ---
    async function openProject(projectId) {
        currentView = 'board';
        render();
        await loadProject(projectId);
    }

    async function loadProject(projectId) {
        try {
            const data = await api(`/projects/${projectId}`);
            currentProject = data;
            renderBoard(data);
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    function renderBoard(data) {
        const main = $('#main-content');
        const { project, members, columns, cards } = data;

        let columnsHtml = '';
        columns.forEach(col => {
            const colCards = cards.filter(c => c.column_id === col.id);
            columnsHtml += `
                <div class="board-column" data-column-id="${col.id}">
                    <div class="column-header">
                        <h4>${escapeHtml(col.nombre)}</h4>
                        <span class="card-count">${colCards.length}</span>
                    </div>
                    <div class="column-cards" data-column-id="${col.id}">
                        ${colCards.map(card => renderCard(card, members)).join('')}
                    </div>
                    <button class="add-card-btn" data-column-id="${col.id}">+ Anadir tarjeta</button>
                </div>
            `;
        });

        main.innerHTML = `
            <div class="board-container" id="board">
                ${columnsHtml}
            </div>
        `;

        // Column header edit
        $$('.column-header h4').forEach(h4 => {
            h4.style.cursor = 'pointer';
            h4.addEventListener('dblclick', () => {
                const newName = prompt('Nuevo nombre de columna:', h4.textContent);
                if (newName && newName.trim()) {
                    const colId = h4.closest('.board-column').dataset.columnId;
                    updateColumn(colId, newName.trim());
                }
            });
        });

        // Add card buttons
        $$('.add-card-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                showNewCardModal(btn.dataset.columnId);
            });
        });

        // Card clicks
        $$('.kanban-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (!card.classList.contains('dragging')) {
                    showCardDetail(card.dataset.cardId);
                }
            });
        });

        initDragAndDrop();
    }

    function renderCard(card, members) {
        const priorityClass = `priority-${card.prioridad}`;
        let assigneeInitial = '';
        if (card.asignado_nombre) {
            assigneeInitial = card.asignado_nombre.charAt(0).toUpperCase();
        }
        const dueDate = card.fecha_limite ? formatDate(card.fecha_limite) : '';
        const isOverdue = card.fecha_limite && new Date(card.fecha_limite) < new Date() && card.estado === 'activa';

        return `
            <div class="kanban-card" draggable="true" data-card-id="${card.id}" data-column-id="${card.column_id}">
                <div class="card-title">${escapeHtml(card.titulo)}</div>
                ${card.descripcion ? `<div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:6px">${escapeHtml(card.descripcion.substring(0, 60))}${card.descripcion.length > 60 ? '...' : ''}</div>` : ''}
                <div class="card-meta">
                    <span class="priority-badge ${priorityClass}">${card.prioridad}</span>
                    ${dueDate ? `<span style="color:${isOverdue ? 'var(--danger)' : ''}">📅 ${dueDate}</span>` : ''}
                    ${assigneeInitial ? `<span class="card-assignee">${assigneeInitial}</span>` : ''}
                </div>
            </div>
        `;
    }

    function initDragAndDrop() {
        const columns = $$('.column-cards');
        const cards = $$('.kanban-card');

        cards.forEach(card => {
            card.addEventListener('dragstart', (e) => {
                draggedCard = card;
                card.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', card.dataset.cardId);
            });

            card.addEventListener('dragend', () => {
                card.classList.remove('dragging');
                draggedCard = null;
                columns.forEach(col => col.classList.remove('drag-over'));
            });

            // Touch support
            card.addEventListener('touchstart', handleTouchStart, { passive: false });
            card.addEventListener('touchmove', handleTouchMove, { passive: false });
            card.addEventListener('touchend', handleTouchEnd);
        });

        columns.forEach(col => {
            col.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                col.classList.add('drag-over');
            });

            col.addEventListener('dragleave', () => {
                col.classList.remove('drag-over');
            });

            col.addEventListener('drop', (e) => {
                e.preventDefault();
                col.classList.remove('drag-over');
                if (!draggedCard) return;

                const cardId = draggedCard.dataset.cardId;
                const newColumnId = col.dataset.columnId;
                const card = currentProject.cards.find(c => c.id === cardId);

                if (card && card.column_id !== newColumnId) {
                    moveCard(cardId, newColumnId);
                }
            });
        });
    }

    // Touch drag support
    let touchDragCard = null;
    let touchStartY = 0;
    let touchClone = null;

    function handleTouchStart(e) {
        touchDragCard = e.currentTarget;
        touchStartY = e.touches[0].clientY;
    }

    function handleTouchMove(e) {
        if (!touchDragCard || touchClone) return;
        e.preventDefault();

        const touch = e.touches[0];
        if (Math.abs(touch.clientY - touchStartY) < 20) return;

        touchClone = touchDragCard.cloneNode(true);
        touchClone.style.position = 'fixed';
        touchClone.style.opacity = '0.8';
        touchClone.style.pointerEvents = 'none';
        touchClone.style.zIndex = '1000';
        touchClone.style.width = touchDragCard.offsetWidth + 'px';
        touchClone.style.left = (touch.clientX - touchDragCard.offsetWidth / 2) + 'px';
        touchClone.style.top = (touch.clientY - 20) + 'px';
        document.body.appendChild(touchClone);
        touchDragCard.style.opacity = '0.3';
    }

    function handleTouchEnd(e) {
        if (!touchDragCard) return;

        if (touchClone) {
            const touch = e.changedTouches[0];
            touchClone.remove();
            touchClone = null;

            const elem = document.elementFromPoint(touch.clientX, touch.clientY);
            const targetCol = elem?.closest('.column-cards');
            if (targetCol) {
                const cardId = touchDragCard.dataset.cardId;
                const newColumnId = targetCol.dataset.columnId;
                const card = currentProject.cards.find(c => c.id === cardId);
                if (card && card.column_id !== newColumnId) {
                    moveCard(cardId, newColumnId);
                }
            }
            touchDragCard.style.opacity = '';
            touchDragCard = null;
        }
    }

    async function moveCard(cardId, newColumnId) {
        try {
            await api(`/cards/${cardId}/move`, {
                method: 'POST',
                body: JSON.stringify({ column_id: newColumnId, orden: 0 })
            });
            await loadProject(currentProject.project.id);
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    async function updateColumn(colId, newName) {
        try {
            await api(`/columns/${colId}`, {
                method: 'PUT',
                body: JSON.stringify({ nombre: newName })
            });
            if (currentProject) loadProject(currentProject.project.id);
        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    // --- Card Detail Modal ---
    async function showCardDetail(cardId) {
        try {
            const [comments, cardRes] = await Promise.all([
                api(`/cards/${cardId}/comments`),
                // get card from current project
                Promise.resolve(currentProject.cards.find(c => c.id === cardId))
            ]);
            const card = cardRes;
            if (!card) { showToast('Tarjeta no encontrada', 'error'); return; }

            const members = currentProject.members;

            const priorityOptions = ['baja', 'media', 'alta', 'urgente'].map(p =>
                `<option value="${p}" ${card.prioridad === p ? 'selected' : ''}>${p.charAt(0).toUpperCase() + p.slice(1)}</option>`
            ).join('');

            const memberOptions = members.map(m =>
                `<option value="${m.id}" ${card.asignado_a_user_id === m.id ? 'selected' : ''}>${escapeHtml(m.nombre)}</option>`
            ).join('');

            const modal = el(`
                <div class="modal-overlay show" id="card-modal">
                    <div class="modal">
                        <div class="modal-header">
                            <h3>✏️ Detalle de Tarjeta</h3>
                            <button class="btn-icon" id="close-modal">✕</button>
                        </div>
                        <div class="modal-body">
                            <div class="form-group">
                                <label>Titulo</label>
                                <input type="text" id="card-title-input" value="${escapeHtml(card.titulo)}">
                            </div>
                            <div class="form-group">
                                <label>Descripcion</label>
                                <textarea id="card-desc-input" rows="3">${escapeHtml(card.descripcion || '')}</textarea>
                            </div>
                            <div class="form-group">
                                <label>Asignado a</label>
                                <select id="card-assignee-select">
                                    <option value="">Sin asignar</option>
                                    ${memberOptions}
                                </select>
                            </div>
                            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
                                <div class="form-group">
                                    <label>Fecha limite</label>
                                    <input type="date" id="card-due-input" value="${card.fecha_limite || ''}">
                                </div>
                                <div class="form-group">
                                    <label>Prioridad</label>
                                    <select id="card-priority-select">${priorityOptions}</select>
                                </div>
                            </div>
                            <div class="card-detail-section" style="margin-top:20px">
                                <h5>Comentarios (${comments.length})</h5>
                                <div class="comments-list" id="comments-list">
                                    ${comments.map(c => `
                                        <div class="comment-item">
                                            <div class="comment-header">
                                                <span class="comment-author">${escapeHtml(c.autor_nombre)}</span>
                                                <span class="comment-time">${formatDateTime(c.created_at)}</span>
                                            </div>
                                            <div class="comment-text">${escapeHtml(c.contenido)}</div>
                                        </div>
                                    `).join('')}
                                    ${comments.length === 0 ? '<p style="color:var(--text-muted);font-size:0.85rem">Sin comentarios</p>' : ''}
                                </div>
                                <div class="comment-input">
                                    <input type="text" id="comment-input" placeholder="Escribe un comentario...">
                                    <button class="btn btn-primary btn-sm" id="btn-add-comment">Enviar</button>
                                </div>
                            </div>
                        </div>
                        <div class="modal-footer">
                            <button class="btn btn-danger btn-sm" id="btn-delete-card">Eliminar</button>
                            <button class="btn btn-secondary btn-sm" id="btn-cancel-card">Cancelar</button>
                            <button class="btn btn-primary btn-sm" id="btn-save-card">Guardar</button>
                        </div>
                    </div>
                </div>
            `);

            document.body.appendChild(modal);

            $('#close-modal').addEventListener('click', () => modal.remove());
            $('#btn-cancel-card').addEventListener('click', () => modal.remove());
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.remove();
            });

            $('#btn-save-card').addEventListener('click', async () => {
                try {
                    await api(`/cards/${cardId}`, {
                        method: 'PUT',
                        body: JSON.stringify({
                            titulo: $('#card-title-input').value,
                            descripcion: $('#card-desc-input').value,
                            asignado_a_user_id: $('#card-assignee-select').value || null,
                            fecha_limite: $('#card-due-input').value || null,
                            prioridad: $('#card-priority-select').value
                        })
                    });
                    modal.remove();
                    showToast('Tarjeta actualizada', 'success');
                    loadProject(currentProject.project.id);
                } catch (e) {
                    showToast(e.message, 'error');
                }
            });

            $('#btn-delete-card').addEventListener('click', async () => {
                if (!confirm('¿Eliminar esta tarjeta?')) return;
                try {
                    await api(`/cards/${cardId}`, { method: 'DELETE' });
                    modal.remove();
                    showToast('Tarjeta eliminada', 'success');
                    loadProject(currentProject.project.id);
                } catch (e) {
                    showToast(e.message, 'error');
                }
            });

            $('#btn-add-comment').addEventListener('click', async () => {
                const input = $('#comment-input');
                const content = input.value.trim();
                if (!content) return;
                try {
                    const newComment = await api(`/cards/${cardId}/comments`, {
                        method: 'POST',
                        body: JSON.stringify({ contenido: content })
                    });
                    input.value = '';
                    const list = $('#comments-list');
                    const item = el(`
                        <div class="comment-item">
                            <div class="comment-header">
                                <span class="comment-author">${escapeHtml(newComment.autor_nombre)}</span>
                                <span class="comment-time">${formatDateTime(newComment.created_at)}</span>
                            </div>
                            <div class="comment-text">${escapeHtml(newComment.contenido)}</div>
                        </div>
                    `);
                    list.appendChild(item);
                    list.scrollTop = list.scrollHeight;
                    showToast('Comentario anadido', 'success');
                } catch (e) {
                    showToast(e.message, 'error');
                }
            });

        } catch (e) {
            showToast(e.message, 'error');
        }
    }

    // --- Modals ---
    function showNewProjectModal() {
        const colors = ['#6366f1', '#22c55e', '#f59e0b', '#ef4444', '#3b82f6', '#ec4899', '#14b8a6', '#8b5cf6'];
        const modal = el(`
            <div class="modal-overlay show" id="project-modal">
                <div class="modal">
                    <div class="modal-header">
                        <h3>Nuevo Proyecto</h3>
                        <button class="btn-icon" id="close-project-modal">✕</button>
                    </div>
                    <div class="modal-body">
                        <div class="form-group">
                            <label>Nombre</label>
                            <input type="text" id="project-name" placeholder="Mi proyecto">
                        </div>
                        <div class="form-group">
                            <label>Descripcion</label>
                            <textarea id="project-desc" rows="2" placeholder="Descripcion opcional"></textarea>
                        </div>
                        <div class="form-group">
                            <label>Color</label>
                            <div style="display:flex;gap:8px;flex-wrap:wrap">
                                ${colors.map(c => `<div class="color-option" data-color="${c}" style="width:36px;height:36px;border-radius:50%;background:${c};cursor:pointer;border:3px solid ${c === '#6366f1' ? 'white' : 'transparent'}"></div>`).join('')}
                            </div>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button class="btn btn-secondary btn-sm" id="btn-cancel-project">Cancelar</button>
                        <button class="btn btn-primary btn-sm" id="btn-create-project">Crear</button>
                    </div>
                </div>
            </div>
        `);

        document.body.appendChild(modal);

        let selectedColor = colors[0];
        modal.querySelectorAll('.color-option').forEach(opt => {
            opt.addEventListener('click', () => {
                modal.querySelectorAll('.color-option').forEach(o => o.style.borderColor = 'transparent');
                opt.style.borderColor = 'white';
                selectedColor = opt.dataset.color;
            });
        });

        $('#close-project-modal').addEventListener('click', () => modal.remove());
        $('#btn-cancel-project').addEventListener('click', () => modal.remove());
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

        $('#btn-create-project').addEventListener('click', async () => {
            const name = $('#project-name').value.trim();
            if (!name) { showToast('Nombre requerido', 'error'); return; }
            try {
                await api('/projects', {
                    method: 'POST',
                    body: JSON.stringify({
                        nombre: name,
                        descripcion: $('#project-desc').value,
                        color: selectedColor
                    })
                });
                modal.remove();
                showToast('Proyecto creado', 'success');
                loadDashboard();
            } catch (e) {
                showToast(e.message, 'error');
            }
        });
    }

    function showNewCardModal(columnId) {
        const modal = el(`
            <div class="modal-overlay show" id="new-card-modal">
                <div class="modal">
                    <div class="modal-header">
                        <h3>Nueva Tarjeta</h3>
                        <button class="btn-icon" id="close-card-modal">✕</button>
                    </div>
                    <div class="modal-body">
                        <div class="form-group">
                            <label>Titulo</label>
                            <input type="text" id="new-card-title" placeholder="Titulo de la tarjeta">
                        </div>
                        <div class="form-group">
                            <label>Descripcion</label>
                            <textarea id="new-card-desc" rows="2" placeholder="Descripcion opcional"></textarea>
                        </div>
                        <div class="form-group">
                            <label>Prioridad</label>
                            <select id="new-card-priority">
                                <option value="baja">Baja</option>
                                <option value="media" selected>Media</option>
                                <option value="alta">Alta</option>
                                <option value="urgente">Urgente</option>
                            </select>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button class="btn btn-secondary btn-sm" id="btn-cancel-newcard">Cancelar</button>
                        <button class="btn btn-primary btn-sm" id="btn-create-newcard">Crear</button>
                    </div>
                </div>
            </div>
        `);

        document.body.appendChild(modal);

        $('#close-card-modal').addEventListener('click', () => modal.remove());
        $('#btn-cancel-newcard').addEventListener('click', () => modal.remove());
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

        $('#btn-create-newcard').addEventListener('click', async () => {
            const title = $('#new-card-title').value.trim();
            if (!title) { showToast('Titulo requerido', 'error'); return; }
            try {
                await api(`/projects/${currentProject.project.id}/cards`, {
                    method: 'POST',
                    body: JSON.stringify({
                        column_id: columnId,
                        titulo: title,
                        descripcion: $('#new-card-desc').value,
                        prioridad: $('#new-card-priority').value
                    })
                });
                modal.remove();
                showToast('Tarjeta creada', 'success');
                loadProject(currentProject.project.id);
            } catch (e) {
                showToast(e.message, 'error');
            }
        });
    }

    // --- Notifications ---
    async function updateNotificationCount() {
        try {
            const data = await api('/notifications/unread-count');
            unreadCount = data.count;
            updateNotificationBadge();
        } catch {}
    }

    function updateNotificationBadge() {
        const badge = $('.notification-badge');
        if (badge) {
            if (unreadCount > 0) {
                badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
                badge.classList.remove('hidden');
            } else {
                badge.classList.add('hidden');
            }
        }
    }

    async function toggleNotifications() {
        const existing = $('.notification-dropdown');
        if (existing) { existing.remove(); return; }

        try {
            notifications = await api('/notifications');
            unreadCount = notifications.filter(n => !n.leida).length;
            updateNotificationBadge();
        } catch { notifications = []; }

        const dropdown = el(`
            <div class="notification-dropdown show">
                <div class="notification-header">
                    <h4>Notificaciones</h4>
                    ${unreadCount > 0 ? '<span style="cursor:pointer;color:var(--primary-light);font-size:0.8rem" id="mark-all-read">Marcar todas</span>' : ''}
                </div>
                <div class="notification-list">
                    ${notifications.length === 0 ? '<div class="empty-state" style="padding:20px"><p>Sin notificaciones</p></div>' : ''}
                </div>
            </div>
        `);

        const list = dropdown.querySelector('.notification-list');
        notifications.forEach(n => {
            const item = el(`
                <div class="notification-item ${n.leida ? '' : 'unread'}" data-id="${n.id}">
                    <h5>${escapeHtml(n.titulo)}</h5>
                    <p>${escapeHtml(n.mensaje)}</p>
                    <div class="time">${formatDateTime(n.created_at)}</div>
                </div>
            `);
            item.addEventListener('click', async () => {
                if (!n.leida) {
                    await api(`/notifications/${n.id}/read`, { method: 'PUT' });
                    n.leida = 1;
                    item.classList.remove('unread');
                    unreadCount = Math.max(0, unreadCount - 1);
                    updateNotificationBadge();
                }
            });
            list.appendChild(item);
        });

        document.body.appendChild(dropdown);
        updateNotificationBadge();

        $('#mark-all-read')?.addEventListener('click', async () => {
            await api('/notifications/read-all', { method: 'PUT' });
            notifications.forEach(n => n.leida = 1);
            $$('.notification-item').forEach(i => i.classList.remove('unread'));
            unreadCount = 0;
            updateNotificationBadge();
        });

        // Close on outside click
        setTimeout(() => {
            document.addEventListener('click', function closeNotifications(e) {
                if (!dropdown.contains(e.target) && !e.target.closest('.notification-bell')) {
                    dropdown.remove();
                    document.removeEventListener('click', closeNotifications);
                }
            });
        }, 100);
    }

    // --- User Menu ---
    function toggleUserMenu() {
        const existing = $('.menu-dropdown');
        if (existing) { existing.remove(); return; }

        const dropdown = el(`
            <div class="menu-dropdown show">
                <div class="menu-item" style="cursor:default;border-bottom:1px solid var(--border)">
                    <strong>${escapeHtml(currentUser?.nombre || '')}</strong><br>
                    <small style="color:var(--text-muted)">${escapeHtml(currentUser?.email || '')}</small>
                </div>
                <div class="menu-item" id="menu-logout">🚪 Cerrar Sesion</div>
            </div>
        `);

        document.body.appendChild(dropdown);
        $('#menu-logout').addEventListener('click', logout);

        setTimeout(() => {
            document.addEventListener('click', function closeMenu(e) {
                if (!dropdown.contains(e.target) && !e.target.closest('.user-avatar')) {
                    dropdown.remove();
                    document.removeEventListener('click', closeMenu);
                }
            });
        }, 100);
    }

    // --- Render ---
    function render() {
        const app = $('#app');

        if (currentView === 'auth') {
            app.innerHTML = `
                <div class="auth-container">
                    <div class="auth-box">
                        <h1>📋 Kanban App</h1>
                        <p class="subtitle">Gestiona tus proyectos de forma sencilla</p>
                        <div class="error-msg" id="auth-error"></div>
                        <div id="auth-forms">
                            <!-- Login Form -->
                            <div id="login-form">
                                <div class="form-group">
                                    <label>Email</label>
                                    <input type="email" id="login-email" placeholder="tu@email.com" value="carlos@demo.com">
                                </div>
                                <div class="form-group">
                                    <label>Contrasena</label>
                                    <input type="password" id="login-password" placeholder="••••••••" value="demo1234">
                                </div>
                                <button class="btn btn-primary" id="btn-login">Iniciar Sesion</button>
                                <p class="auth-switch">¿No tienes cuenta? <a id="show-register">Registrate</a></p>
                            </div>
                            <!-- Register Form -->
                            <div id="register-form" style="display:none">
                                <div class="form-group">
                                    <label>Nombre</label>
                                    <input type="text" id="reg-nombre" placeholder="Tu nombre">
                                </div>
                                <div class="form-group">
                                    <label>Email</label>
                                    <input type="email" id="reg-email" placeholder="tu@email.com">
                                </div>
                                <div class="form-group">
                                    <label>Contrasena</label>
                                    <input type="password" id="reg-password" placeholder="Minimo 6 caracteres">
                                </div>
                                <button class="btn btn-primary" id="btn-register">Registrarse</button>
                                <p class="auth-switch">¿Ya tienes cuenta? <a id="show-login">Inicia sesion</a></p>
                            </div>
                        </div>
                        <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border);text-align:center">
                            <small style="color:var(--text-muted)">Demo: carlos@demo.com / demo1234</small>
                        </div>
                    </div>
                </div>
            `;

            $('#btn-login').addEventListener('click', async () => {
                await login($('#login-email').value, $('#login-password').value);
            });
            $('#btn-register').addEventListener('click', async () => {
                const pass = $('#reg-password').value;
                if (pass.length < 6) { showToast('La contrasena debe tener al menos 6 caracteres', 'error'); return; }
                await register($('#reg-nombre').value, $('#reg-email').value, pass);
            });
            $('#login-password').addEventListener('keypress', (e) => { if (e.key === 'Enter') $('#btn-login').click(); });

            $('#show-register').addEventListener('click', () => {
                $('#login-form').style.display = 'none';
                $('#register-form').style.display = 'block';
            });
            $('#show-login').addEventListener('click', () => {
                $('#register-form').style.display = 'none';
                $('#login-form').style.display = 'block';
            });

        } else if (currentView === 'dashboard' || currentView === 'board') {
            const initials = currentUser?.nombre?.charAt(0)?.toUpperCase() || '?';
            const headerTitle = currentView === 'board' && currentProject ? escapeHtml(currentProject.project.nombre) : '📋 Kanban App';

            app.innerHTML = `
                <div class="app-layout active">
                    <header class="app-header">
                        <div class="header-left">
                            ${currentView === 'board' ? '<button class="back-btn" id="btn-back">←</button>' : ''}
                            <h2>${headerTitle}</h2>
                        </div>
                        <div class="header-right">
                            <button class="notification-bell" id="btn-notifications">
                                🔔
                                <span class="notification-badge hidden" id="notif-badge">0</span>
                            </button>
                            <div class="user-avatar" id="btn-user-menu">${initials}</div>
                        </div>
                    </header>
                    <main class="main-content" id="main-content">
                        <div class="loading"><div class="spinner"></div></div>
                    </main>
                    <button class="fab" id="btn-fab">+</button>
                </div>
            `;

            $('#btn-notifications').addEventListener('click', toggleNotifications);
            $('#btn-user-menu').addEventListener('click', toggleUserMenu);

            if (currentView === 'board') {
                $('#btn-back')?.addEventListener('click', () => {
                    currentView = 'dashboard';
                    currentProject = null;
                    render();
                    loadDashboard();
                });
                $('#btn-fab')?.addEventListener('click', () => {
                    if (currentProject && currentProject.columns.length > 0) {
                        showNewCardModal(currentProject.columns[0].id);
                    }
                });
            }

            updateNotificationBadge();
        }
    }

    // --- Utilities ---
    function escapeHtml(str) {
        if (!str) return '';
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    function formatDate(dateStr) {
        try {
            const d = new Date(dateStr + 'T00:00:00');
            return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
        } catch { return dateStr; }
    }

    function formatDateTime(iso) {
        try {
            const d = new Date(iso);
            const now = new Date();
            const diff = (now - d) / 1000;
            if (diff < 60) return 'Ahora';
            if (diff < 3600) return `Hace ${Math.floor(diff/60)} min`;
            if (diff < 86400) return `Hace ${Math.floor(diff/3600)}h`;
            return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        } catch { return iso; }
    }

    // --- PWA ---
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/static/sw.js').catch(() => {});
    }

    // --- Init ---
    async function init() {
        const savedUser = localStorage.getItem('kanban_user');
        if (savedUser) {
            try { currentUser = JSON.parse(savedUser); } catch {}
        }

        const authed = await checkAuth();
        if (authed) {
            await enterApp();
        } else {
            render();
        }
    }

    init();

})();
