const productGrid = document.getElementById("productGrid");
const weedGrid = document.getElementById("weedGrid");
const greenMedicalGrid = document.getElementById("greenMedicalGrid");
const strainGrid = document.getElementById("strainGrid");
const statusText = document.getElementById("statusText");
const refreshBtn = document.getElementById("refreshBtn");

const addProductForm = document.getElementById("addProductForm");
const productNameInput = document.getElementById("productName");
const productUrlInput = document.getElementById("productUrl");

const addStrainForm = document.getElementById("addStrainForm");
const strainNameInput = document.getElementById("strainName");
const strainUrlInput = document.getElementById("strainUrl");

function formatPrice(price) {
    if (price === null || price === undefined) {
        return "Kein Preis gefunden";
    }

    return (
        price.toLocaleString("de-DE", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }) + " €/g"
    );
}

function escapeHtml(value) {
    return String(value || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function renderProductCards(container, products, options = {}) {
    const {
        emptyTitle = "Noch keine Produkte vorhanden.",
        emptyText = "Füge oben einen Link hinzu.",
        showDelete = false,
        deleteType = "product",
        sourceLabel = "geprüft"
    } = options;

    container.innerHTML = "";

    if (!products || !products.length) {
        container.innerHTML = `
      <article class="card empty-card">
        <h3>${escapeHtml(emptyTitle)}</h3>
        <p class="price-info">${escapeHtml(emptyText)}</p>
      </article>
    `;
        return;
    }

    products.forEach((product) => {
        const card = document.createElement("article");
        card.className = "card";

        const hasError = product.error !== null && product.error !== undefined;
        const hasPrice =
            product.lowestPrice !== null && product.lowestPrice !== undefined;

        const productName = escapeHtml(
            product.name || product.customName || "Unbekanntes Produkt"
        );

        const productUrl = escapeHtml(product.url || "#");
        const checkedAt = escapeHtml(product.checkedAt || "");
        const foundCount = product.foundPrices ? product.foundPrices.length : 0;

        const thc = product.thc ? escapeHtml(product.thc) : "Keine Angabe";
        const cbd = product.cbd ? escapeHtml(product.cbd) : null;

        let priceInfo = "";

        if (foundCount > 1) {
            priceInfo = `${foundCount} Preise gefunden. Angezeigt wird nur der niedrigste.`;
        } else if (foundCount === 1) {
            priceInfo = "1 Preis gefunden.";
        } else if (product.source) {
            priceInfo = product.source;
        }

        card.innerHTML = `
      <div class="card-header">
        <h3>${productName}</h3>

        <span class="badge ${hasError ? "error" : ""}">
          ${hasError ? "Fehler" : escapeHtml(sourceLabel)}
        </span>
      </div>

      <div class="thc-box">
        <div class="thc-label">THC-Gehalt</div>

        <div class="thc-value">
          ${thc}
        </div>
      </div>

      ${cbd
                ? `
            <div class="cbd-box">
              <div class="cbd-label">CBD-Gehalt</div>

              <div class="cbd-value">
                ${cbd}
              </div>
            </div>
          `
                : ""
            }

      <div class="price-box">
        <div class="price-label">Niedrigster Preis</div>

        <div class="price">
          ${hasPrice ? formatPrice(product.lowestPrice) : "Kein Preis gefunden"}
        </div>
      </div>

      ${priceInfo
                ? `<p class="price-info">${escapeHtml(priceInfo)}</p>`
                : ""
            }

      ${hasError
                ? `<p class="error-message">${escapeHtml(product.error)}</p>`
                : ""
            }

      ${checkedAt
                ? `<div class="meta">Geprüft am: ${checkedAt}</div>`
                : ""
            }

      <div class="card-actions">
        <a href="${productUrl}" target="_blank" rel="noopener">
          Öffnen
        </a>

        ${showDelete
                ? `<button class="delete-btn" type="button" data-type="${deleteType}" data-url="${productUrl}">
                Löschen
              </button>`
                : ""
            }
      </div>
    `;

        container.appendChild(card);
    });

    document.querySelectorAll(".delete-btn").forEach((button) => {
        button.addEventListener("click", async () => {
            const url = button.dataset.url;
            const type = button.dataset.type;

            if (type === "strain") {
                await deleteStrain(url);
            } else {
                await deleteProduct(url);
            }
        });
    });
}

function renderWeedGroups(groups) {
    weedGrid.innerHTML = "";

    if (!groups || !groups.length) {
        weedGrid.innerHTML = `
      <article class="card empty-card">
        <h3>Keine Weed.de Gruppen gefunden.</h3>
        <p class="price-info">Die Weed.de Daten konnten nicht geladen werden.</p>
      </article>
    `;
        return;
    }

    groups.forEach((group) => {
        const groupElement = document.createElement("div");
        groupElement.className = "weed-group weed-sub-accordion";

        groupElement.innerHTML = `
      <button class="weed-group-title" type="button">
        <span>
          <h3>${escapeHtml(group.title)}</h3>
          <small>${group.products ? group.products.length : 0} Produkte gefunden</small>
        </span>

        <span class="weed-group-actions">
          <a class="text-link" href="${escapeHtml(group.url)}" target="_blank" rel="noopener">
            Weed.de öffnen
          </a>

          <span class="accordion-icon">+</span>
        </span>
      </button>

      <div class="weed-group-content">
        <section class="product-grid"></section>
      </div>
    `;

        const groupGrid = groupElement.querySelector(".product-grid");

        weedGrid.appendChild(groupElement);

        if (group.error) {
            groupGrid.innerHTML = `
        <article class="card empty-card">
          <h3>Fehler</h3>
          <p class="error-message">${escapeHtml(group.error)}</p>
        </article>
      `;
        } else {
            renderProductCards(groupGrid, group.products, {
                emptyTitle: "Keine Weed.de Produkte gefunden.",
                emptyText: "Die Weed.de Produktsuche konnte keine Preise auslesen.",
                showDelete: false,
                sourceLabel: "Weed.de"
            });
        }

        const header = groupElement.querySelector(".weed-group-title");

        header.addEventListener("click", (event) => {
            if (event.target.closest("a")) {
                return;
            }

            groupElement.classList.toggle("is-open");
        });
    });
}

function renderStrains(strains) {
    strainGrid.innerHTML = "";

    if (!strains || !strains.length) {
        strainGrid.innerHTML = `
      <article class="card empty-card">
        <h3>Noch keine Sorten vorhanden.</h3>
        <p class="price-info">
          Füge oben einen Weed.de Strain-Link hinzu.
        </p>
      </article>
    `;
        return;
    }

    strains.forEach((strain) => {
        const card = document.createElement("article");
        card.className = "card";

        const hasError = strain.error !== null && strain.error !== undefined;
        const hasPrice =
            strain.lowestPrice !== null && strain.lowestPrice !== undefined;

        const thc = strain.thc ? escapeHtml(strain.thc) : "Keine Angabe";

        const productList = (strain.products || [])
            .slice(0, 4)
            .map((product) => {
                const productThc = product.thc ? ` · THC ${escapeHtml(product.thc)}` : "";

                return `
          <div class="product-mini">
            ${escapeHtml(product.name)}${productThc} — <strong>${formatPrice(product.lowestPrice)}</strong>
          </div>
        `;
            })
            .join("");

        card.innerHTML = `
      <div class="card-header">
        <h3>${escapeHtml(strain.name || strain.customName || "Unbekannte Sorte")}</h3>

        <span class="badge ${hasError ? "error" : ""}">
          ${hasError ? "Fehler" : "beobachtet"}
        </span>
      </div>

      <div class="thc-box">
        <div class="thc-label">THC-Gehalt</div>

        <div class="thc-value">
          ${thc}
        </div>
      </div>

      <div class="price-box">
        <div class="price-label">Günstigster Sortenpreis</div>

        <div class="price">
          ${hasPrice ? formatPrice(strain.lowestPrice) : "Kein Preis gefunden"}
        </div>
      </div>

      ${productList
                ? `<div class="product-mini-list">${productList}</div>`
                : `<p class="price-info">Keine passenden Produkte gefunden.</p>`
            }

      ${hasError
                ? `<p class="error-message">${escapeHtml(strain.error)}</p>`
                : ""
            }

      <div class="meta">
        Geprüft am: ${escapeHtml(strain.checkedAt || "Unbekannt")}
      </div>

      <div class="card-actions">
        <a href="${escapeHtml(strain.url)}" target="_blank" rel="noopener">
          Strain öffnen
        </a>

        <button class="delete-btn" type="button" data-type="strain" data-url="${escapeHtml(strain.url)}">
          Löschen
        </button>
      </div>
    `;

        strainGrid.appendChild(card);
    });

    document.querySelectorAll(".delete-btn").forEach((button) => {
        button.addEventListener("click", async () => {
            const url = button.dataset.url;
            const type = button.dataset.type;

            if (type === "strain") {
                await deleteStrain(url);
            } else {
                await deleteProduct(url);
            }
        });
    });
}

async function loadMedcanProducts() {
    const response = await fetch("/api/prices");

    if (!response.ok) {
        throw new Error("MedCanOneStop-Produkte konnten nicht geladen werden.");
    }

    const products = await response.json();

    renderProductCards(productGrid, products, {
        emptyTitle: "Noch keine Produkte vorhanden.",
        emptyText: "Füge oben einen MedCanOneStop Produktlink hinzu.",
        showDelete: true,
        deleteType: "product",
        sourceLabel: "geprüft"
    });
}

async function loadWeedCheapest() {
    const response = await fetch("/api/weed-cheapest");

    if (!response.ok) {
        throw new Error("Weed.de Produkte konnten nicht geladen werden.");
    }

    const groups = await response.json();

    renderWeedGroups(groups);
}

async function loadGreenMedicalProducts() {
    const response = await fetch("/api/greenmedical-products");

    if (!response.ok) {
        throw new Error("GreenMedical-Produkte konnten nicht geladen werden.");
    }

    const data = await response.json();

    if (data.error) {
        greenMedicalGrid.innerHTML = `
      <article class="card empty-card">
        <h3>Fehler</h3>
        <p class="error-message">${escapeHtml(data.error)}</p>
      </article>
    `;
        return;
    }

    renderProductCards(greenMedicalGrid, data.products, {
        emptyTitle: "Keine GreenMedical Produkte gefunden.",
        emptyText: "Die GreenMedical Produktliste konnte keine Preise auslesen.",
        showDelete: false,
        sourceLabel: "GreenMedical"
    });
}

async function loadStrains() {
    const response = await fetch("/api/strains");

    if (!response.ok) {
        throw new Error("Weed.de Sorten konnten nicht geladen werden.");
    }

    const strains = await response.json();

    renderStrains(strains);
}

async function loadAll() {
    try {
        statusText.textContent = "Daten werden geladen...";
        refreshBtn.disabled = true;

        await Promise.all([
            loadMedcanProducts(),
            loadWeedCheapest(),
            loadGreenMedicalProducts(),
            loadStrains()
        ]);

        statusText.textContent = `Aktualisiert: ${new Date().toLocaleString("de-DE")}`;
    } catch (error) {
        statusText.textContent = error.message;
    } finally {
        refreshBtn.disabled = false;
    }
}

async function addProduct(event) {
    event.preventDefault();

    const name = productNameInput.value.trim();
    const url = productUrlInput.value.trim();

    if (!url) {
        statusText.textContent = "Bitte gib einen Produkt-Link ein.";
        return;
    }

    try {
        statusText.textContent = "Produkt wird hinzugefügt...";

        const response = await fetch("/api/products", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ name, url })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Produkt konnte nicht hinzugefügt werden.");
        }

        productNameInput.value = "";
        productUrlInput.value = "";

        await loadAll();
    } catch (error) {
        statusText.textContent = error.message;
    }
}

async function addStrain(event) {
    event.preventDefault();

    const name = strainNameInput.value.trim();
    const url = strainUrlInput.value.trim();

    if (!url) {
        statusText.textContent = "Bitte gib einen Weed.de Strain-Link ein.";
        return;
    }

    try {
        statusText.textContent = "Sorte wird hinzugefügt...";

        const response = await fetch("/api/strains", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ name, url })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Sorte konnte nicht hinzugefügt werden.");
        }

        strainNameInput.value = "";
        strainUrlInput.value = "";

        await loadAll();
    } catch (error) {
        statusText.textContent = error.message;
    }
}

async function deleteProduct(url) {
    try {
        statusText.textContent = "Produkt wird gelöscht...";

        const response = await fetch("/api/products", {
            method: "DELETE",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ url })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Produkt konnte nicht gelöscht werden.");
        }

        await loadAll();
    } catch (error) {
        statusText.textContent = error.message;
    }
}

async function deleteStrain(url) {
    try {
        statusText.textContent = "Sorte wird gelöscht...";

        const response = await fetch("/api/strains", {
            method: "DELETE",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ url })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Sorte konnte nicht gelöscht werden.");
        }

        await loadAll();
    } catch (error) {
        statusText.textContent = error.message;
    }
}

function initAccordions() {
    document.querySelectorAll(".accordion").forEach((accordion) => {
        const header = accordion.querySelector(".accordion-header");

        header.addEventListener("click", () => {
            accordion.classList.toggle("is-open");
        });
    });
}

refreshBtn.addEventListener("click", loadAll);
addProductForm.addEventListener("submit", addProduct);
addStrainForm.addEventListener("submit", addStrain);

initAccordions();
loadAll();