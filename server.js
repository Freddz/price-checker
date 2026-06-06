const express = require("express");
const axios = require("axios");
const cheerio = require("cheerio");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright");

const app = express();
const PORT = process.env.PORT || 3000;

const PRODUCTS_FILE = path.join(__dirname, "products.json");
const STRAINS_FILE = path.join(__dirname, "strains.json");

const WEED_CHEAPEST_URLS = [
    {
        title: "Günstigste Cannabisblüten — Medium THC",
        url: "https://www.weed.de/produktsuche/cannabisblueten?sortId=5&thcRatios=mediumTHC"
    },
    {
        title: "Günstigste Cannabisblüten — High THC",
        url: "https://www.weed.de/produktsuche/cannabisblueten?sortId=5&thcRatios=highTHC"
    },
    {
        title: "Günstigste Cannabisblüten — Very High THC",
        url: "https://www.weed.de/produktsuche/cannabisblueten?sortId=5&thcRatios=veryHighTHC"
    }
];

const GREENMEDICAL_PHARMACY_URL =
    "https://greenmedical.health/de/cannabis/pharmacy/canna_colonia";

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function readJsonFile(filePath, fallback = []) {
    try {
        if (!fs.existsSync(filePath)) {
            fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), "utf8");
        }

        const data = fs.readFileSync(filePath, "utf8");
        return JSON.parse(data);
    } catch (error) {
        console.error(`Fehler beim Lesen von ${filePath}:`, error.message);
        return fallback;
    }
}

function saveJsonFile(filePath, data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
    } catch (error) {
        console.error(`Fehler beim Speichern von ${filePath}:`, error.message);
    }
}

function cleanText(value) {
    return String(value || "")
        .replace(/\u00A0/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function cleanTitle(title) {
    return cleanText(title)
        .replace("– MedCanOneStop", "")
        .replace("- MedCanOneStop", "")
        .replace("MedCanOneStop", "")
        .replace("» Preisübersicht", "")
        .replace("» Samen, Bewertungen & Anbau", "")
        .trim();
}

function normalizePrice(value) {
    if (!value) return null;

    const number = Number(String(value).replace(",", "."));

    if (Number.isNaN(number)) return null;

    return number;
}

function extractThc(text, fallbackName = "") {
    const fullText = cleanText(`${text || ""} ${fallbackName || ""}`);

    const patterns = [
        /THC\s*[:\-]?\s*([0-9]+(?:[,.][0-9]+)?)\s*%/i,
        /([0-9]+(?:[,.][0-9]+)?)\s*%\s*THC/i,
        /THC\s+([0-9]+(?:[,.][0-9]+)?)/i,
        /(?:^|\s)([0-9]{2})\s*\/\s*[0-9]{1,2}(?:\s|$)/i
    ];

    for (const pattern of patterns) {
        const match = fullText.match(pattern);

        if (match && match[1]) {
            return `${match[1].replace(".", ",")} %`;
        }
    }

    return null;
}

function absoluteUrl(href, baseUrl) {
    try {
        return new URL(href, baseUrl).href;
    } catch {
        return href;
    }
}

async function fetchHtml(url) {
    const response = await axios.get(url, {
        headers: {
            "User-Agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
            Accept:
                "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
            "Accept-Language": "de-DE,de;q=0.9,en;q=0.8"
        },
        timeout: 20000
    });

    return response.data;
}

function extractMedcanPrices(text) {
    const normalizedText = cleanText(text);
    const prices = [];

    const priceAfterLabelRegex =
        /Preis\s*:\s*([0-9]+(?:[,.][0-9]{1,2})?)\s*€\s*\/\s*g(?:\s*-\s*([0-9]+(?:[,.][0-9]{1,2})?)\s*€?\s*\/?\s*g?)?/gi;

    let match;

    while ((match = priceAfterLabelRegex.exec(normalizedText)) !== null) {
        const firstPrice = normalizePrice(match[1]);
        const secondPrice = normalizePrice(match[2]);

        if (firstPrice !== null) prices.push(firstPrice);
        if (secondPrice !== null) prices.push(secondPrice);
    }

    if (prices.length === 0) {
        const generalPriceRegex =
            /([0-9]+(?:[,.][0-9]{1,2})?)\s*€\s*\/\s*g/gi;

        while ((match = generalPriceRegex.exec(normalizedText)) !== null) {
            const price = normalizePrice(match[1]);
            if (price !== null) prices.push(price);
        }
    }

    return [...new Set(prices.filter((price) => price > 0 && price < 100))].sort(
        (a, b) => a - b
    );
}

function extractWeedProductCards($, baseUrl, limit = 12) {
    const products = [];

    $("a").each((index, element) => {
        const link = $(element);
        const href = link.attr("href") || "";
        const text = cleanText(link.text());

        if (!href.includes("/produkt/")) return;

        const priceMatch = text.match(
            /ab\s*€\s*([0-9]+(?:[,.][0-9]{1,2})?)\s*\/\s*g/i
        );

        if (!priceMatch) return;

        const price = normalizePrice(priceMatch[1]);
        if (price === null) return;

        let name = text
            .replace(/^Neu\s*/i, "")
            .replace(/^\d+[,.]\d+\s*\(\d+\)\s*/i, "")
            .replace(/\s*ab\s*€\s*[0-9]+(?:[,.][0-9]{1,2})?\s*\/\s*g.*$/i, "")
            .replace(/\s+THC\s+[0-9]+(?:[,.][0-9]+)?%\s+CBD.*$/i, "")
            .replace(/\s+CBD\s+[0-9]+(?:[,.][0-9]+)?.*$/i, "")
            .trim();

        if (!name) name = "Weed.de Produkt";

        const url = absoluteUrl(href, baseUrl);
        const thc = extractThc(text, name);

        const alreadyExists = products.some((product) => product.url === url);
        if (alreadyExists) return;

        products.push({
            source: "Weed.de",
            name,
            url,
            lowestPrice: price,
            foundPrices: [price],
            thc,
            checkedAt: new Date().toLocaleString("de-DE"),
            error: null
        });
    });

    return products.sort((a, b) => a.lowestPrice - b.lowestPrice).slice(0, limit);
}

function normalizeProductNameForCompare(name) {
    return cleanText(name)
        .toLowerCase()
        .replace(/[–—-]/g, "-")
        .replace(/\s+/g, " ")
        .trim();
}

function extractGreenMedicalProductsFromText(text, baseUrl, limit = 36) {
    const lines = text
        .split(/\n+/)
        .map((line) => cleanText(line))
        .filter(Boolean);

    const productMap = new Map();

    const startIndexes = [];

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].toLowerCase();

        if (
            line === "auf lager" ||
            line === "nicht verfügbar" ||
            line === "verfügbar"
        ) {
            startIndexes.push(i);
        }
    }

    for (let index = 0; index < startIndexes.length; index++) {
        const start = startIndexes[index];
        const end = startIndexes[index + 1] || lines.length;

        const block = lines.slice(start, end);
        const blockText = block.join(" ");

        if (!/€\s*\/\s*g/i.test(blockText)) continue;

        if (
            /vape|pen|kartusche|kartuschen|komplettsystem|grundgerät|inhalationslösung|stück/i.test(
                blockText
            )
        ) {
            continue;
        }

        const priceMatch = blockText.match(
            /([0-9]+(?:[,.][0-9]{1,2})?)\s*€\s*\/\s*g/i
        );

        const thcMatch = blockText.match(
            /THC\s*([0-9]+(?:[,.][0-9]+)?)\s*%/i
        );

        const cbdMatch = blockText.match(
            /CBD\s*(<)?\s*([0-9]+(?:[,.][0-9]+)?)\s*%/i
        );

        const bezeichnungIndex = block.findIndex(
            (line) => line.toLowerCase() === "bezeichnung"
        );

        if (!priceMatch || !thcMatch || bezeichnungIndex === -1) continue;

        const cultivarLine = block[bezeichnungIndex - 1] || "";
        const productNameLine = block[bezeichnungIndex + 1] || "";

        if (!cultivarLine || !productNameLine) continue;

        const price = normalizePrice(priceMatch[1]);

        if (price === null) continue;

        const thc = `${thcMatch[1].replace(".", ",")} %`;

        let cbd = null;

        if (cbdMatch) {
            cbd = `${cbdMatch[1] ? "<" : ""}${cbdMatch[2].replace(".", ",")} %`;
        }

        const name = `${productNameLine} — ${cultivarLine}`;

        const compareKey = normalizeProductNameForCompare(name);

        const product = {
            source: "GreenMedical",
            name,
            url: baseUrl,
            lowestPrice: price,
            foundPrices: [price],
            thc,
            cbd,
            checkedAt: new Date().toLocaleString("de-DE"),
            error: null
        };

        if (!productMap.has(compareKey)) {
            productMap.set(compareKey, product);
            continue;
        }

        const existingProduct = productMap.get(compareKey);

        if (price < existingProduct.lowestPrice) {
            productMap.set(compareKey, product);
        }
    }

    return Array.from(productMap.values())
        .sort((a, b) => a.lowestPrice - b.lowestPrice)
        .slice(0, limit);
}

async function scrapeMedcanProduct(product) {
    try {
        const html = await fetchHtml(product.url);
        const $ = cheerio.load(html);

        const pageTitle =
            cleanTitle($("h1").first().text()) ||
            cleanTitle($("title").text()) ||
            product.name ||
            "Unbekanntes Produkt";

        const bodyText = $("body").text();

        const foundPrices = extractMedcanPrices(bodyText);
        const lowestPrice = foundPrices.length ? foundPrices[0] : null;
        const thc = extractThc(bodyText, `${pageTitle} ${product.name}`);

        return {
            source: "MedCanOneStop",
            name: pageTitle,
            customName: product.name,
            url: product.url,
            lowestPrice,
            foundPrices,
            thc,
            checkedAt: new Date().toLocaleString("de-DE"),
            error: null
        };
    } catch (error) {
        console.error(`Fehler bei ${product.url}:`, error.message);

        return {
            source: "MedCanOneStop",
            name: product.name || "Unbekanntes Produkt",
            customName: product.name,
            url: product.url,
            lowestPrice: null,
            foundPrices: [],
            thc: extractThc(product.name),
            checkedAt: new Date().toLocaleString("de-DE"),
            error: "Produkt konnte nicht geladen werden."
        };
    }
}

async function scrapeWeedCheapestProducts() {
    const allResults = [];

    for (const search of WEED_CHEAPEST_URLS) {
        try {
            const html = await fetchHtml(search.url);
            const $ = cheerio.load(html);

            const products = extractWeedProductCards($, search.url, 12);

            allResults.push({
                source: "Weed.de",
                title: search.title,
                url: search.url,
                products,
                checkedAt: new Date().toLocaleString("de-DE"),
                error: null
            });
        } catch (error) {
            console.error(`Fehler bei Weed.de Suche ${search.title}:`, error.message);

            allResults.push({
                source: "Weed.de",
                title: search.title,
                url: search.url,
                products: [],
                checkedAt: new Date().toLocaleString("de-DE"),
                error: "Weed.de Produktsuche konnte nicht geladen werden."
            });
        }
    }

    return allResults;
}

async function scrapeGreenMedicalProducts() {
    let browser;

    try {
        browser = await chromium.launch({
            headless: true
        });

        const page = await browser.newPage({
            locale: "de-DE",
            userAgent:
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36"
        });

        await page.goto(GREENMEDICAL_PHARMACY_URL, {
            waitUntil: "domcontentloaded",
            timeout: 30000
        });

        const liveButton = page.getByText("Livebestand Übersicht", {
            exact: false
        });

        await liveButton.click({
            timeout: 15000
        });

        await page.waitForLoadState("networkidle", {
            timeout: 30000
        });

        await page.waitForTimeout(1500);

        const finalUrl = page.url();
        const text = await page.locator("body").innerText();

        const products = extractGreenMedicalProductsFromText(text, finalUrl, 36);

        return {
            source: "GreenMedical",
            title: "GreenMedical CannaColonia Livebestand",
            url: finalUrl,
            products,
            checkedAt: new Date().toLocaleString("de-DE"),
            error: null
        };
    } catch (error) {
        console.error("Fehler bei GreenMedical:", error.message);

        return {
            source: "GreenMedical",
            title: "GreenMedical CannaColonia Livebestand",
            url: GREENMEDICAL_PHARMACY_URL,
            products: [],
            checkedAt: new Date().toLocaleString("de-DE"),
            error:
                "GreenMedical Livebestand konnte nicht geladen werden. Prüfe, ob Playwright installiert ist."
        };
    } finally {
        if (browser) {
            await browser.close();
        }
    }
}

async function scrapeWeedStrain(strain) {
    try {
        const html = await fetchHtml(strain.url);
        const $ = cheerio.load(html);

        const title =
            cleanTitle($("h1").first().text()) ||
            cleanTitle($("title").text()) ||
            strain.name ||
            "Unbekannte Sorte";

        const bodyText = $("body").text();
        const products = extractWeedProductCards($, strain.url, 20);
        const thc = extractThc(bodyText, `${title} ${strain.name}`);

        const foundPrices = products
            .map((product) => product.lowestPrice)
            .filter((price) => price !== null)
            .sort((a, b) => a - b);

        const lowestPrice = foundPrices.length ? foundPrices[0] : null;

        return {
            source: "Weed.de Strain",
            name: title,
            customName: strain.name,
            url: strain.url,
            lowestPrice,
            foundPrices,
            products,
            thc,
            checkedAt: new Date().toLocaleString("de-DE"),
            error: null
        };
    } catch (error) {
        console.error(`Fehler bei Strain ${strain.url}:`, error.message);

        return {
            source: "Weed.de Strain",
            name: strain.name || "Unbekannte Sorte",
            customName: strain.name,
            url: strain.url,
            lowestPrice: null,
            foundPrices: [],
            products: [],
            thc: extractThc(strain.name),
            checkedAt: new Date().toLocaleString("de-DE"),
            error: "Sorte konnte nicht geladen werden."
        };
    }
}

app.get("/api/prices", async (req, res) => {
    const products = readJsonFile(PRODUCTS_FILE, []);
    const results = await Promise.all(products.map(scrapeMedcanProduct));
    res.json(results);
});

app.get("/api/weed-cheapest", async (req, res) => {
    const result = await scrapeWeedCheapestProducts();
    res.json(result);
});

app.get("/api/greenmedical-products", async (req, res) => {
    const result = await scrapeGreenMedicalProducts();
    res.json(result);
});

app.get("/api/strains", async (req, res) => {
    const strains = readJsonFile(STRAINS_FILE, []);
    const results = await Promise.all(strains.map(scrapeWeedStrain));
    res.json(results);
});

app.post("/api/products", (req, res) => {
    const { name, url } = req.body;

    if (!url || !url.trim()) {
        return res.status(400).json({
            error: "Bitte gib einen Produkt-Link ein."
        });
    }

    if (!url.startsWith("https://")) {
        return res.status(400).json({
            error: "Bitte gib eine gültige https-URL ein."
        });
    }

    const products = readJsonFile(PRODUCTS_FILE, []);

    const alreadyExists = products.some(
        (product) => product.url.trim() === url.trim()
    );

    if (alreadyExists) {
        return res.status(400).json({
            error: "Dieses Produkt ist bereits vorhanden."
        });
    }

    const newProduct = {
        name: name && name.trim() ? name.trim() : "Neues Produkt",
        url: url.trim()
    };

    products.push(newProduct);
    saveJsonFile(PRODUCTS_FILE, products);

    res.json({
        message: "Produkt wurde hinzugefügt.",
        product: newProduct
    });
});

app.delete("/api/products", (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({
            error: "Keine URL angegeben."
        });
    }

    const products = readJsonFile(PRODUCTS_FILE, []);

    const filteredProducts = products.filter(
        (product) => product.url.trim() !== url.trim()
    );

    saveJsonFile(PRODUCTS_FILE, filteredProducts);

    res.json({
        message: "Produkt wurde gelöscht."
    });
});

app.post("/api/strains", (req, res) => {
    const { name, url } = req.body;

    if (!url || !url.trim()) {
        return res.status(400).json({
            error: "Bitte gib einen Weed.de Strain-Link ein."
        });
    }

    if (!url.startsWith("https://www.weed.de/strains/")) {
        return res.status(400).json({
            error: "Bitte gib einen gültigen Weed.de Strain-Link ein."
        });
    }

    const strains = readJsonFile(STRAINS_FILE, []);

    const alreadyExists = strains.some(
        (strain) => strain.url.trim() === url.trim()
    );

    if (alreadyExists) {
        return res.status(400).json({
            error: "Diese Sorte wird bereits beobachtet."
        });
    }

    const newStrain = {
        name: name && name.trim() ? name.trim() : "Neue Sorte",
        url: url.trim()
    };

    strains.push(newStrain);
    saveJsonFile(STRAINS_FILE, strains);

    res.json({
        message: "Sorte wurde hinzugefügt.",
        strain: newStrain
    });
});

app.delete("/api/strains", (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({
            error: "Keine URL angegeben."
        });
    }

    const strains = readJsonFile(STRAINS_FILE, []);

    const filteredStrains = strains.filter(
        (strain) => strain.url.trim() !== url.trim()
    );

    saveJsonFile(STRAINS_FILE, filteredStrains);

    res.json({
        message: "Sorte wurde gelöscht."
    });
});

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
    console.log(`Preischecker läuft auf http://localhost:${PORT}`);
});
