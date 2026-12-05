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

const GROUP_KEY = "flat.groupBy";
function storedGroupBy() {
  try {
    return localStorage.getItem(GROUP_KEY) === "location" ? "location" : "type";
  } catch {
    return "type";
  }
}

let groupBy = storedGroupBy();
let activeFilter = "all";
const closedGroups = new Set();

function groupValue(i) {
  return groupBy === "type" ? i.category || "Other" : i.location || "Other";
}

function matchesFilter(i) {
  if (activeFilter === "all") return true;
  if (activeFilter === "low") return Number(i.quantity) <= 1;
  if (activeFilter === "expiring") {
    const e = expiryInfo(i.expiry);
    return Boolean(e && e.days <= 7);
  }
  const sep = activeFilter.indexOf(":");
  const dim = activeFilter.slice(0, sep);
  const value = activeFilter.slice(sep + 1);
  if (dim === "type") return (i.category || "Other") === value;
  if (dim === "location") return (i.location || "Other") === value;
  return true;
}

function itemCard(i) {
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
        <span class="tag">${escapeHtml(groupBy === "type" ? i.location || "Other" : i.category || "Other")}</span>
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
}

function renderFilterChips(all) {
  const lowCount = all.filter((i) => Number(i.quantity) <= 1).length;
  const expCount = all.filter((i) => {
    const e = expiryInfo(i.expiry);
    return e && e.days <= 7;
  }).length;
  const values = [...new Set(all.map((i) => groupValue(i)))].sort((a, b) => a.localeCompare(b));

  const chips = [
    { key: "all", label: "All", count: all.length },
    { key: "low", label: "Low stock", count: lowCount },
    { key: "expiring", label: "Expiring", count: expCount },
    ...values.map((v) => ({
      key: `${groupBy}:${v}`,
      label: v,
      count: all.filter((i) => groupValue(i) === v).length,
    })),
  ];

  if (!chips.some((c) => c.key === activeFilter)) activeFilter = "all";

  $("#filter-chips").innerHTML = chips
    .map(
      (c) => `
      <button class="chip ${activeFilter === c.key ? "active" : ""}" data-filter="${escapeHtml(c.key)}">
        ${escapeHtml(c.label)} <span>${c.count}</span>
      </button>`
    )
    .join("");
}

function renderInventory() {
  const all = inventory;
  const low = all.filter((i) => Number(i.quantity) <= 1);
  const expiring = all.filter((i) => {
    const e = expiryInfo(i.expiry);
    return e && e.days <= 7;
  });

  const dimensionCount = new Set(all.map((i) => groupValue(i))).size;
  const dimensionLabel = groupBy === "type" ? "Types" : "Locations";

  $("#inventory-stats").innerHTML = `
    <div class="stat"><div class="value">${all.length}</div><div class="label">Items tracked</div></div>
    <div class="stat ${low.length ? "amber" : ""}"><div class="value">${low.length}</div><div class="label">Low stock</div></div>
    <div class="stat ${expiring.length ? "red" : ""}"><div class="value">${expiring.length}</div><div class="label">Expiring soon</div></div>
    <div class="stat"><div class="value">${dimensionCount}</div><div class="label">${dimensionLabel}</div></div>
  `;

  renderFilterChips(all);

  const search = $("#inventory-search").value.trim().toLowerCase();
  const items = all.filter(
    (i) =>
      matchesFilter(i) &&
      (!search || `${i.name} ${i.category} ${i.location}`.toLowerCase().includes(search))
  );

  const wrap = $("#inventory-list");
  if (!items.length) {
    wrap.innerHTML = `<div class="empty">${
      all.length ? "No items match this filter." : "No items yet. Tap + to add your first item."
    }</div>`;
    return;
  }

  const groups = new Map();
  for (const i of items) {
    const key = groupValue(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }

  const sortedGroups = [...groups.entries()].sort(
    (a, b) => (a[0] === "Other") - (b[0] === "Other") || a[0].localeCompare(b[0])
  );

  wrap.innerHTML = sortedGroups
    .map(([name, list]) => {
      const key = `${groupBy}:${name}`;
      return `
      <details class="group" ${closedGroups.has(key) ? "" : "open"} data-group="${escapeHtml(key)}">
        <summary>
          <span class="group-name">${escapeHtml(name)}</span>
          <span class="group-count">${list.length}</span>
        </summary>
        <div class="item-grid">${list.map(itemCard).join("")}</div>
      </details>`;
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
$("#filter-chips").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-filter]");
  if (!chip) return;
  activeFilter = chip.dataset.filter;
  renderInventory();
});

function updateGroupToggle() {
  $$("[data-group-by]").forEach((btn) => {
    const on = btn.dataset.groupBy === groupBy;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", String(on));
  });
}

$$("[data-group-by]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (groupBy === btn.dataset.groupBy) return;
    groupBy = btn.dataset.groupBy;
    try {
      localStorage.setItem(GROUP_KEY, groupBy);
    } catch {}
    activeFilter = "all";
    updateGroupToggle();
    renderInventory();
  });
});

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

$("#inventory-list").addEventListener(
  "toggle",
  (e) => {
    const d = e.target;
    if (!d.classList || !d.classList.contains("group")) return;
    if (d.open) closedGroups.delete(d.dataset.group);
    else closedGroups.add(d.dataset.group);
  },
  true
);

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
  if (!editForm.elements.category.value) editForm.elements.category.value = "Other";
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
$("#fab-add").addEventListener("click", () => {
  const wrap = $("#inventory-form-wrap");
  wrap.open = true;
  wrap.scrollIntoView({ behavior: "smooth", block: "start" });
  setTimeout(() => $("#inventory-form [name='name']").focus(), 300);
});

if (window.matchMedia("(max-width: 560px)").matches) {
  $("#inventory-form-wrap").open = false;
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

updateGroupToggle();
load();
setInterval(() => {
  if (!document.hidden && client) load();
}, 15000);
