const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const cfg = window.FLAT_CONFIG || {};
const configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);
const client = configured
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

let inventory = [];

const escapeHtml = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );

/* Runs a Supabase query builder and throws on error. */
async function query(builder) {
  const { data, error } = await builder;
  if (error) throw new Error(error.message || "Supabase error");
  return data;
}

let toastTimer;
function toast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

async function load() {
  if (!client) return renderNotConfigured();
  try {
    inventory = await query(
      client
        .from("inventory")
        .select("*")
        .order("category", { ascending: true })
        .order("name", { ascending: true })
    );
    renderInventory();
  } catch (err) {
    toast(err.message, true);
  }
}

async function mutate(fn, successMessage) {
  try {
    await fn();
    if (successMessage) toast(successMessage);
    await load();
  } catch (err) {
    toast(err.message, true);
  }
}

function renderNotConfigured() {
  $("#config-banner").hidden = false;
  $("#inventory-stats").innerHTML = "";
  $("#inventory-list").innerHTML = `<div class="empty">Configure Supabase to start tracking inventory.</div>`;
}

function expiryInfo(dateStr) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr + "T00:00:00");
  const days = Math.round((d - today) / 86400000);
  if (days < 0) return { days, level: "red", text: `Expired ${-days}d ago` };
  if (days === 0) return { days, level: "red", text: "Expires today" };
  if (days <= 7) return { days, level: "amber", text: `Expires in ${days}d` };
  return { days, level: "", text: `Exp ${dateStr}` };
}

function renderInventory() {
  const all = inventory;
  const low = all.filter((i) => Number(i.quantity) <= 1);
  const expiring = all.filter((i) => {
    const e = expiryInfo(i.expiry);
    return e && e.days <= 7;
  });

  $("#inventory-stats").innerHTML = `
    <div class="stat"><div class="value">${all.length}</div><div class="label">Items tracked</div></div>
    <div class="stat ${low.length ? "amber" : ""}"><div class="value">${low.length}</div><div class="label">Low stock</div></div>
    <div class="stat ${expiring.length ? "red" : ""}"><div class="value">${expiring.length}</div><div class="label">Expiring soon</div></div>
    <div class="stat"><div class="value">${new Set(all.map((i) => i.location)).size}</div><div class="label">Locations</div></div>
  `;

  const search = $("#inventory-search").value.trim().toLowerCase();
  const filter = $("#inventory-filter").value;

  const items = all.filter((i) => {
    if (search && !`${i.name} ${i.category} ${i.location}`.toLowerCase().includes(search)) return false;
    if (filter === "low" && Number(i.quantity) > 1) return false;
    if (filter === "expiring") {
      const e = expiryInfo(i.expiry);
      if (!e || e.days > 7) return false;
    }
    return true;
  });

  const wrap = $("#inventory-list");
  if (!items.length) {
    wrap.innerHTML = `<div class="empty">No items here yet. Add something above to start tracking.</div>`;
    return;
  }

  wrap.innerHTML = items
    .map((i) => {
      const e = expiryInfo(i.expiry);
      const lowStock = Number(i.quantity) <= 1;
      const cls = e && e.days < 0 ? "expired" : lowStock ? "low" : "";
      return `
        <article class="item ${cls}" data-id="${i.id}">
          <div class="item-top">
            <div>
              <div class="item-name">${escapeHtml(i.name)}</div>
              <div class="item-qty">${Number(i.quantity)} ${escapeHtml(i.unit)}</div>
            </div>
          </div>
          <div class="tags">
            <span class="tag">${escapeHtml(i.category)}</span>
            <span class="tag">${escapeHtml(i.location)}</span>
            ${e ? `<span class="tag ${e.level}">${escapeHtml(e.text)}</span>` : ""}
            ${lowStock ? `<span class="tag amber">Low stock</span>` : ""}
          </div>
          <div class="item-actions">
            <div class="stepper">
              <button data-action="dec" aria-label="Decrease">−</button>
              <span class="q">${Number(i.quantity)}</span>
              <button data-action="inc" aria-label="Increase">+</button>
            </div>
            <span class="spacer"></span>
            <button class="btn small" data-action="edit" title="Edit">Edit</button>
            <button class="btn small danger" data-action="del" title="Delete">✕</button>
          </div>
        </article>`;
    })
    .join("");
}

/* ---------- events ---------- */
$("#inventory-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!client) return toast("Configure Supabase first", true);
  const form = e.target;
  const body = Object.fromEntries(new FormData(form));
  if (!body.name.trim()) return;
  mutate(async () => {
    await query(
      client.from("inventory").insert({
        name: body.name.trim(),
        quantity: Number(body.quantity) || 0,
        unit: body.unit || "pcs",
        category: body.category || "Other",
        location: body.location || "Pantry",
        expiry: body.expiry || null,
      })
    );
    form.reset();
    form.querySelector('[name="quantity"]').value = 1;
    form.querySelector('[name="unit"]').value = "pcs";
  }, "Item added");
});

$("#inventory-search").addEventListener("input", renderInventory);
$("#inventory-filter").addEventListener("change", renderInventory);

$("#inventory-list").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const card = e.target.closest("[data-id]");
  if (!card) return;
  const id = Number(card.dataset.id);
  const item = inventory.find((i) => i.id === id);
  if (!item) return;
  const action = btn.dataset.action;

  if (action === "inc" || action === "dec") {
    const delta = action === "inc" ? 1 : -1;
    const quantity = Math.max(0, Number(item.quantity) + delta);
    mutate(() => query(client.from("inventory").update({ quantity }).eq("id", id)));
  } else if (action === "edit") {
    openEdit(item);
  } else if (action === "del") {
    if (!confirm(`Delete "${item.name}"?`)) return;
    mutate(() => query(client.from("inventory").delete().eq("id", id)), "Deleted");
  }
});

/* ---------- edit dialog ---------- */
const editDialog = $("#edit-dialog");
const editForm = $("#edit-form");

function openEdit(item) {
  editForm.reset();
  editForm.elements.item_id.value = item.id;
  editForm.elements.name.value = item.name;
  editForm.elements.quantity.value = item.quantity;
  editForm.elements.unit.value = item.unit;
  editForm.elements.category.value = item.category;
  editForm.elements.location.value = item.location;
  editForm.elements.expiry.value = item.expiry || "";
  editDialog.showModal();
}

$("#edit-cancel").addEventListener("click", () => editDialog.close());
editDialog.addEventListener("click", (e) => {
  if (e.target === editDialog) editDialog.close();
});

editForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!client) return toast("Configure Supabase first", true);
  const f = e.target;
  const payload = {
    name: f.elements.name.value.trim(),
    quantity: Number(f.elements.quantity.value) || 0,
    unit: f.elements.unit.value || "pcs",
    category: f.elements.category.value || "Other",
    location: f.elements.location.value || "Pantry",
    expiry: f.elements.expiry.value || null,
  };
  if (!payload.name) return;
  const id = Number(f.elements.item_id.value);
  editDialog.close();
  mutate(() => query(client.from("inventory").update(payload).eq("id", id)), "Item updated");
});

/* ---------- init ---------- */
load();
setInterval(() => {
  if (!document.hidden && client) load();
}, 15000);
