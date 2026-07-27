/* ═══════════════════════════════════════
   CONFIG & UTILITIES (copied from template)
═══════════════════════════════════════ */
const API_URL = "https://script.google.com/macros/s/AKfycbx7XXZ15NBEgPtpczHaTdP30x19qglk1jjn5R_lUE8-QOTTaCBCxEmJoIX44Fm3vI2x/exec"; // Enter your GAS Web App Executable URL
const CACHE_EXPIRY_MS = 5 * 60 * 1000;

function getCache(key) {
  const cached = localStorage.getItem(key);
  if (!cached) return null;
  try {
    const { timestamp, data } = JSON.parse(cached);
    if (Date.now() - timestamp > CACHE_EXPIRY_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return data;
  } catch (e) {
    localStorage.removeItem(key);
    return null;
  }
}
function setCache(key, data) { localStorage.setItem(key, JSON.stringify({ timestamp: Date.now(), data })); }
function showLoading() { document.getElementById("loadingOverlay").style.display = "flex"; }
function hideLoading() { document.getElementById("loadingOverlay").style.display = "none"; }

function normalizePhone(phone) {
  phone = phone.toString().trim().replace(/\s+/g, "").replace(/\-/g, "");
  if (phone.startsWith("+234")) {
    phone = "0" + phone.slice(4);
  } else if (phone.startsWith("234")) {
    phone = "0" + phone.slice(3);
  }
  if (phone.length === 10 && !phone.startsWith("0")) {
    phone = "0" + phone;
  }
  return phone;
}

function maskPhoneNumber(phone) {
  if (!phone || phone.length < 5) return phone;
  const firstTwo = phone.substring(0, 2);
  const lastOne = phone.substring(phone.length - 1);
  const asterisks = "*".repeat(phone.length - 3);
  return firstTwo + asterisks + lastOne;
}

function fmt(n) { return Number(n).toLocaleString(); }
function escHtml(str) { return String(str).replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/'/g,"&#39;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

/* ═══════════════════════════════════════
   STATE
═══════════════════════════════════════ */
let products = [];              // filtered + sorted rows from the "Tools" sheet
let whatsappNumber = "";        // whatsapp_number from the "Settings" sheet
let activeProduct = null;       // product currently open in the detail modal
let pendingOrder = null;        // { product, hasQty, quantity, total }
let pendingCheckoutUser = null; // { name, phone } once verified this session

/* ═══════════════════════════════════════
   INIT
═══════════════════════════════════════ */
async function init() {
  openStoreModal();
  showLoading();
  await Promise.all([loadSettings(), loadProducts()]);
  hideLoading();
}

function openStoreModal() {
  const modal = document.getElementById("storeModal");
  modal.style.display = "flex";
  setTimeout(() => modal.classList.add("open"), 50);
}

/* ═══════════════════════════════════════
   DATA FETCHING
═══════════════════════════════════════ */
async function loadSettings() {
  const cached = getCache("vw_settings");
  if (cached) { whatsappNumber = cached[0].whatsapp_number; return; }
  try {
    const response = await fetch(API_URL + "?action=getSettings&origin=" + encodeURIComponent(window.location.origin));
    const result = await response.json();
    if (result.success) {
      setCache("vw_settings", result.data);
      whatsappNumber = result.data[0].whatsapp_number;
    }
  } catch (error) { console.error("Failed to fetch Settings sheet:", error); }
}

async function loadProducts() {
  const cached = getCache("vw_products");
  if (cached) { processProducts(cached); renderProducts(); return; }
  try {
    const response = await fetch(API_URL + "?action=getProducts&origin=" + encodeURIComponent(window.location.origin));
    const result = await response.json();
    if (result.success) {
      setCache("vw_products", result.data);
      processProducts(result.data);
      renderProducts();
    }
  } catch (error) { console.error("Failed to fetch Tools sheet:", error); }
}

// Availablity column: only Y / YES rows are shown (default Y if blank)
function isAvailable(p) {
  const a = (p.Availablity || "Y").toString().trim().toUpperCase();
  return a === "Y" || a === "YES";
}
// QTY column: quantity box only shows when this is Y / YES
function needsQuantity(p) {
  const q = (p.QTY || "").toString().trim().toUpperCase();
  return q === "Y" || q === "YES";
}
// Sort_No column: numeric ascending, blanks/invalid pushed to the end
function sortValue(p) {
  const n = parseFloat(p.Sort_No);
  return isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
}

function processProducts(rows) {
  products = rows
    .filter(p => p && p["Product Name"] && p["Product Name"].toString().trim() !== "")
    .filter(isAvailable)
    .sort((a, b) => sortValue(a) - sortValue(b));
}

/* ═══════════════════════════════════════
   LIST CARD UI RENDERING
═══════════════════════════════════════ */
function renderProducts() {
  const container = document.getElementById("productList");
  const filtered = products;
  window._plist = filtered;

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="material-symbols-outlined">search_off</span>
        <div>No products found</div>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map((p, idx) => `
    <div class="list-card" onclick="openProductModal(${idx})">
      <img class="list-card-img" src="${escHtml(p.Image || "")}" alt="${escHtml(p["Product Name"])}">
      <div class="list-card-name">${escHtml(p["Product Name"])}</div>
      <span class="material-symbols-outlined list-card-arrow">chevron_right</span>
    </div>
  `).join("");
}

/* ═══════════════════════════════════════
   PRODUCT DETAIL MODAL
═══════════════════════════════════════ */
function openProductModal(idx) {
  const p = window._plist[idx];
  if (!p) return;
  activeProduct = p;

  document.getElementById("pmImage").src = p.Image || "";
  document.getElementById("pmImage").alt = p["Product Name"] || "";
  document.getElementById("pmName").textContent = p["Product Name"];
  document.getElementById("pmDescription").textContent = p.Description || "";
  document.getElementById("pmPrice").textContent = "₦" + fmt(p.Price);

  const initialPriceEl = document.getElementById("pmInitialPrice");
  if (p["initial Price"]) {
    initialPriceEl.textContent = "₦" + fmt(p["initial Price"]);
    initialPriceEl.style.display = "inline";
  } else {
    initialPriceEl.style.display = "none";
  }

  const qtyBox = document.getElementById("pmQuantityBox");
  const totalBox = document.getElementById("pmTotalBox");
  if (needsQuantity(p)) {
    qtyBox.style.display = "flex";
    document.getElementById("pmQtyInput").value = 1;
    totalBox.style.display = "block";
    updateProductTotal();
  } else {
    qtyBox.style.display = "none";
    totalBox.style.display = "none";
  }

  renderProductModalActions();

  const modal = document.getElementById("productModal");
  modal.style.display = "flex";
  setTimeout(() => modal.classList.add("open"), 10);
}

function closeProductModal() {
  const modal = document.getElementById("productModal");
  modal.classList.remove("open");
  setTimeout(() => modal.style.display = "none", 300);
}

function changeProductQty(delta) {
  const input = document.getElementById("pmQtyInput");
  let val = parseInt(input.value, 10) || 1;
  val = Math.max(1, val + delta);
  input.value = val;
  updateProductTotal();
}

function onQtyInputChange() {
  const input = document.getElementById("pmQtyInput");
  let val = parseInt(input.value, 10);
  if (!val || val < 1) val = 1;
  input.value = val;
  updateProductTotal();
}

function updateProductTotal() {
  if (!activeProduct) return;
  const qty = parseInt(document.getElementById("pmQtyInput").value, 10) || 1;
  const total = Number(activeProduct.Price) * qty;
  document.getElementById("pmTotalBox").innerHTML = `<div><b>Order Total:</b> ₦${fmt(total)}</div>`;
}

/* ═══════════════════════════════════════
   VERIFICATION-AWARE ACTION AREA
   (mirrors the cart modal's checkout / dispatch toggle)
═══════════════════════════════════════ */
function renderProductModalActions() {
  const userDetails = document.getElementById("pmUserDetails");
  const proceedBtn = document.getElementById("pmProceedBtn");
  const dispatchBtn = document.getElementById("pmDispatchBtn");

  if (pendingCheckoutUser && pendingCheckoutUser.phone) {
    document.getElementById("pmConfirmName").textContent = pendingCheckoutUser.name;
    document.getElementById("pmConfirmPhone").textContent = maskPhoneNumber(pendingCheckoutUser.phone);
    userDetails.style.display = "block";
    proceedBtn.style.display = "none";
    dispatchBtn.style.display = "flex";
  } else {
    userDetails.style.display = "none";
    proceedBtn.style.display = "flex";
    dispatchBtn.style.display = "none";
  }
}

function handleProductCheckout() {
  if (!activeProduct) return;
  const hasQty = needsQuantity(activeProduct);
  const quantity = hasQty ? (parseInt(document.getElementById("pmQtyInput").value, 10) || 1) : 1;
  const total = Number(activeProduct.Price) * quantity;

  pendingOrder = { product: activeProduct, hasQty, quantity, total };
  openPhoneCheckModal();
}

/* ═══════════════════════════════════════
   PHONE VERIFICATION MODAL — copied exactly from template
═══════════════════════════════════════ */
function openPhoneCheckModal() {
  document.getElementById("checkPhone").value = "";
  document.getElementById("checkPhoneValidationMsg").style.display = "none";
  const modal = document.getElementById("phoneCheckModal");
  modal.style.display = "flex";
  setTimeout(() => modal.classList.add("open"), 10);
}

function closePhoneCheckModal() {
  const modal = document.getElementById("phoneCheckModal");
  modal.classList.remove("open");
  setTimeout(() => modal.style.display = "none", 300);
}

async function verifyPhoneProceed() {
  const phoneInput = document.getElementById("checkPhone").value.trim();
  const cleanPhoneStr = phoneInput.replace(/\D/g, "");
  const phoneVal = document.getElementById("checkPhoneValidationMsg");

  if (cleanPhoneStr.length < 11) { phoneVal.style.display = "block"; return; }
  else { phoneVal.style.display = "none"; }

  showLoading();
  try {
    const fullPhone = normalizePhone(cleanPhoneStr);
    const response = await fetch(API_URL + "?action=findDelivery&phone=" + fullPhone + "&origin=" + encodeURIComponent(window.location.origin));
    const result = await response.json();
    hideLoading();

    if (result.success && result.found) {
      const fetchedName = result.data.Name || result.data.name;
      pendingCheckoutUser = { name: fetchedName, phone: fullPhone };
      closePhoneCheckModal();
      renderProductModalActions();
    } else {
      closePhoneCheckModal();
      openRegistrationModal("", phoneInput);
    }
  } catch (e) {
    hideLoading();
    alert("Network timeout verifying profile. Try again.");
  }
}

/* ═══════════════════════════════════════
   REGISTRATION MODAL — copied exactly from template
═══════════════════════════════════════ */
function openRegistrationModal(preFillName = "", preFillPhone = "") {
  document.getElementById("regName").value = preFillName;
  document.getElementById("regPhone").value = preFillPhone;
  const modal = document.getElementById("registerModal");
  modal.style.display = "flex";
  setTimeout(() => modal.classList.add("open"), 10);
}

function closeRegistrationModal() {
  const modal = document.getElementById("registerModal");
  modal.classList.remove("open");
  setTimeout(() => modal.style.display = "none", 300);
}

async function submitRegistration() {
  const nameInput = document.getElementById("regName").value.trim();
  const phoneInput = document.getElementById("regPhone").value.trim();
  const cleanPhoneStr = phoneInput.replace(/\D/g, "");

  if (!nameInput || cleanPhoneStr.length < 11) {
    alert("Please enter a valid name and an 11-digit phone number.");
    return;
  }

  showLoading();
  try {
    const fullPhone = normalizePhone(cleanPhoneStr);
    const url = `${API_URL}?action=registerCustomer&name=${encodeURIComponent(nameInput)}&phone=${fullPhone}&origin=${encodeURIComponent(window.location.origin)}`;
    const response = await fetch(url, { method: 'POST' });
    const result = await response.json();
    hideLoading();

    if (result.success) {
      pendingCheckoutUser = { name: nameInput, phone: fullPhone };
      closeRegistrationModal();
      renderProductModalActions();
    } else {
      alert("Registration failed: " + result.error);
    }
  } catch (err) {
    hideLoading();
    console.error(err);
    alert("System fault communicating with Server. Try again.");
  }
}

/* ═══════════════════════════════════════
   WHATSAPP DISPATCH — copied exactly from template
═══════════════════════════════════════ */
function formatAdminWhatsApp(phone) {
  if (phone === undefined || phone === null || phone === "") return null;
  let p = phone.toString().replace(/\D/g, '');
  if (p.startsWith("0")) p = "234" + p.slice(1);
  return p;
}

function confirmAndDispatchProduct() {
  if (!pendingCheckoutUser || !pendingOrder) return;
  const { product, hasQty, quantity, total } = pendingOrder;

  const orderMessage = hasQty
    ? `Hello👋
*I need this service,*
Product: ${product["Product Name"]}

Quantity: ${quantity}

_Price: ₦${fmt(product.Price)} Total: ₦${fmt(total)}_

${pendingCheckoutUser.name}
${pendingCheckoutUser.phone}`
    : `Hello👋
*I need this service,*
Product: ${product["Product Name"]}

_Price: ₦${fmt(product.Price)}_

${pendingCheckoutUser.name}
${pendingCheckoutUser.phone}`;

  const cleanAdminPhone = formatAdminWhatsApp(whatsappNumber);
  if (!cleanAdminPhone) {
    alert("Checkout Error: The Store Admin's WhatsApp number is missing or failed to load. Please check your Settings sheet.");
    return;
  }

  const encodedMsg = encodeURIComponent(orderMessage);
  window.open(`https://wa.me/${cleanAdminPhone}?text=${encodedMsg}`, '_blank');

  pendingOrder = null;
  closeProductModal();
}

init();
