// ==========================================
// LIMINAL AI REBIRTH 2.1 (English + Spanish, follow-ups)
// Private rebuild of Liminal AI 1.1. Plain browser script, no build step.
// Uses the same DOM ids: messages, userInput, moodStatus, themeButton.
// ==========================================
(function () {
"use strict";

// ---------- 1. Config & storage ----------
const VERSION = "Rebirth 2.1";
const BACKEND_URL = "https://liminal-ai-backend.onrender.com";
const LIMITS = { context: 12, contextChars: 1000, corrections: 50, input: 8000, value: 200 };
const TIMEOUT_MS = 15000;
const KEYS = { memory: "liminalRebirth.memory", corrections: "liminalRebirth.corrections",
    context: "liminalRebirth.context", theme: "liminalRebirth.theme" };

const byId = id => (typeof document === "undefined" ? null : document.getElementById(id));
const lastPicked = new WeakMap();
// Random choice that never repeats the previous one from the same list.
const pick = list => {
    const options = list.length > 1 ? list.filter(x => x !== lastPicked.get(list)) : list;
    const choice = options[Math.floor(Math.random() * options.length)];
    lastPicked.set(list, choice);
    return choice;
};
const isObject = v => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const store = {
    get(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    set(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); }
        catch { console.warn(`Liminal: could not save ${key}.`); }
    }
};

// Object with no prototype, so keys like "constructor" are just keys.
const memory = Object.create(null);
const savedMemory = store.get(KEYS.memory);
if (isObject(savedMemory)) {
    for (const [k, v] of Object.entries(savedMemory)) if (typeof v === "string") memory[k] = v;
}
const loadList = (key, valid) => {
    const value = store.get(key);
    return Array.isArray(value) ? value.filter(valid) : [];
};
let corrections = loadList(KEYS.corrections, c => isObject(c) && typeof c.key === "string");
let context = loadList(KEYS.context, c => isObject(c) && typeof c.text === "string");

const state = { topic: null, key: null, mood: "neutral", confidence: "high", last: null, lang: "en" };

// ---------- 2. Mood & context ----------
const MOODS = { neutral: "😐 Neutral", happy: "😊 Happy", curious: "🤔 Curious",
    excited: "🤩 Excited", thoughtful: "🧠 Thoughtful", confused: "😕 Confused",
    playful: "😎 Playful", helpful: "🤝 Helpful" };

function setMood(mood) {
    state.mood = Object.hasOwn(MOODS, mood) ? mood : "neutral";
    const element = byId("moodStatus");
    if (element) element.textContent = MOODS[state.mood];
}

function addContext(role, text) {
    context.push({ role, text: String(text).slice(0, LIMITS.contextChars), time: new Date().toISOString() });
    context = context.slice(-LIMITS.context);
    store.set(KEYS.context, context);
}

function clearContext() {
    context = [];
    state.topic = state.key = state.last = null;
    store.set(KEYS.context, context);
}

// ---------- 3. Normalization & matching ----------
// Replacements apply to whole words only, so "u.s." is left alone.
const WORDS = { "what's": "what is", whats: "what is", wats: "what is", "who's": "who is",
    "where's": "where is", "how's": "how is", "that's": "that is", thats: "that is",
    "i'm": "i am", im: "i am", "i've": "i have", ive: "i have", "i'll": "i will", "i'd": "i would",
    "you're": "you are", youre: "you are", "don't": "do not", dont: "do not",
    "can't": "cannot", cant: "cannot", "doesn't": "does not", "didn't": "did not", "isn't": "is not",
    ur: "your", u: "you", pls: "please", plz: "please", fav: "favorite",
    favourite: "favorite", colour: "color", thx: "thanks", thanx: "thanks" };

function normalize(text) {
    return String(text || "")
        .toLowerCase()
        .replace(/[‘’]/g, "'")               // phone keyboards
        .replace(/[,!?]+|\.+(?=\s|$)/g, " ") // punctuation, but not 3.5
        .split(/\s+/)
        .filter(Boolean)
        .map(word => (Object.hasOwn(WORDS, word) ? WORDS[word] : word))
        .join(" ")
        .replace(/\b(bruh+|brah+|bro{2,})\b/g, "bro");
}

// True if the words differ by one typo (edit or swapped letters).
function oneTypo(a, b) {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) ||
        a.slice(i + 1) === b.slice(i) ||
        (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

// The WHOLE message must match a phrase. No stray-word matches.
function matches(text, phrases) {
    const words = text.split(" ");
    return phrases.some(phrase => {
        const target = phrase.split(" ");
        return target.length === words.length && target.every((w, i) => oneTypo(words[i], w));
    });
}

// ---------- 4. Memory, corrections, forget ----------
const cleanKey = key => normalize(key).replace(/^my\s+/, "").slice(0, 40).trim();
const saveMemory = () => store.set(KEYS.memory, memory);

function remember(key, value) {
    key = cleanKey(key);
    value = String(value).trim().replace(/[.!]+$/, "").slice(0, LIMITS.value);
    if (!key || !value) return null;
    const old = memory[key];
    memory[key] = value;
    state.topic = state.key = key;
    saveMemory();
    return old === undefined
        ? `Got it. I'll remember that your ${key} is ${value}.`
        : `Got it. I've updated your ${key} to ${value}.`;
}

const getMemory = key => memory[cleanKey(key)];

function recall(key) {
    const value = getMemory(key);
    if (value === undefined) return `I don't remember your ${key} yet.`;
    state.topic = state.key = cleanKey(key);
    return `Your ${key} is ${value}.`;
}

function correct(key, value) {
    const old = memory[cleanKey(key)] ?? null;
    if (!remember(key, value)) return null;
    corrections.push({ key: cleanKey(key), oldValue: old, newValue: getMemory(key) });
    corrections = corrections.slice(-LIMITS.corrections);
    store.set(KEYS.corrections, corrections);
    setMood("helpful");
    return `You're right, I've corrected it. Your ${cleanKey(key)} is now ${getMemory(key)}.`;
}

// Forgetting also removes the value from the correction log and chat context.
function forget(key) {
    key = cleanKey(key);
    if (key === "everything" || key === "all") {
        for (const k of Object.keys(memory)) delete memory[k];
        corrections = [];
        clearContext();
    } else if (memory[key] !== undefined) {
        const values = [memory[key], ...corrections.filter(c => c.key === key)
            .flatMap(c => [c.oldValue, c.newValue])].filter(Boolean).map(v => v.toLowerCase());
        delete memory[key];
        corrections = corrections.filter(c => c.key !== key);
        context = context.filter(c => !values.some(v => c.text.toLowerCase().includes(v)));
        state.topic = state.key = null;
    } else {
        return `I don't have a memory about your ${key}.`;
    }
    saveMemory();
    store.set(KEYS.corrections, corrections);
    store.set(KEYS.context, context);
    return key === "everything" || key === "all" ? "Done. I forgot everything." : `Okay, I forgot your ${key}.`;
}

// Only these are saved from casual "my X is Y". Anything else needs "remember that".
const AUTO_KEYS = /^(name|location|birthday|age|hobby|favorite [a-z]+( [a-z]+)?)$/;
const QUESTION = /^(what|who|where|when|why|how|is|are|do|does|can)\b/;

// Uses the raw text so names and places keep their capital letters.
function handleMemory(raw, text) {
    const source = raw.trim().replace(/[‘’]/g, "'");
    let m;

    if ((m = text.match(/^forget (?:about )?(?:my )?(.+)$/)) && !["it", "this", "you", "me"].includes(m[1]) && !(m[1] === "that" && !state.key)) {
        return forget(m[1] === "that" && state.key ? state.key : m[1]);
    }

    const isQuestion = source.endsWith("?") || QUESTION.test(text);
    if (!isQuestion) {
        // Corrections: "no, my name is X", "actually it's Y", "i meant Z"
        const fix = source.match(/^(?:no|nope|actually|that(?:'s| is) wrong)\b[\s,.]*(.+)$/i);
        const body = fix ? fix[1] : source;
        if (fix && (m = body.match(/^my\s+(.+?)\s+is\s+(.+)$/i))) return correct(m[1], m[2]);
        if (state.key && (m = body.match(fix ? /^(?:it is|it's|i meant?)\s+(.+)$/i : /^i meant\s+(.+)$/i))) {
            return correct(state.key, m[1]);
        }
        if ((m = source.match(/^remember(?: that)? my\s+(.+?)\s+is\s+(.+)$/i))) return remember(m[1], m[2]);
        if ((m = source.match(/^my\s+(.+?)\s+is\s+(.+)$/i)) && AUTO_KEYS.test(cleanKey(m[1]))) {
            return remember(m[1], m[2]);
        }
        if ((m = source.match(/^i live in\s+(.+)$/i))) return remember("location", m[1]);
        if ((m = source.match(/^i like\s+(?!(?:it|that|this|you)\b)(.+)$/i))) {
            const likes = new Set((memory.likes || "").split(", ").filter(Boolean));
            likes.add(m[1].replace(/[.!]+$/, ""));
            remember("likes", [...likes].join(", "));
            return `Got it, you like ${m[1].replace(/[.!]+$/, "")}. 👍`;
        }
    }

    if ((m = text.match(/^(?:what is|tell me|do you know) my (.+)$/))) return recall(m[1]);
    if (text === "where do i live") return recall("location");
    if ((m = text.match(/^what (color|game|food|song|music|movie|animal) do i like$/))) {
        return recall(`favorite ${m[1]}`);
    }
    if (matches(text, ["what do you remember", "show my memories", "what do you know about me", "show memory"])) {
        const keys = Object.keys(memory);
        return keys.length
            ? "Here's what I remember:\n\n" + keys.map(k => `• ${k} = ${memory[k]}`).join("\n")
            : "I don't remember anything yet.";
    }
    if (matches(text, ["show corrections", "what have you learned"])) {
        return corrections.length
            ? corrections.map(c => `• ${c.key}: ${c.oldValue || "unknown"} → ${c.newValue}`).join("\n")
            : "I haven't learned any corrections yet.";
    }
    return null;
}

// ---------- 5. Conversation routes (one ordered table) ----------
// [category, mood, pattern or phrase list, reply or replies]
const EXPLAIN = (topic, answer) => ["knowledge", "curious",
    new RegExp(`^(?:what is|what does|explain) (?:a |an )?(?:${topic})(?: in (?:programming|coding)| do| mean)?$`), answer];

const ROUTES = [
    ["easter", "playful", /^ping$/, "Pong! 🏓"],
    ["easter", "playful", /^hello world$/, "Ah, the sacred first words. 💻✨"],
    ["easter", "playful", /^sudo\b/, "Nice try. You don't have root here. 😎"],
    ["easter", "thoughtful", /^(is this the backrooms|where are we)$/, "Yellow walls, humming lights, one chatbot. You tell me. 💛"],
    ["easter", "playful", /^bob$/, "He blinked. 👁️"],
    ["easter", "playful", /^johnson$/, "He's bald and weird. 🗿"],
    ["easter", "playful", /^bro$/, ["Bro. 😭", "Yeah, bro?", "Bro 💀", "I'm listening, bro. 😎"]],
    ["greeting", "happy", /^(hi+|hello|hey+|yo|sup|hiya|good (morning|afternoon|evening))( there| liminal)?$/,
        ["Hey! What's on your mind? 👋", "Hello! Ready when you are. 🤖", "Yo! What are we working on? 😎",
         "Oh, a visitor in the hallway. Hi! 💛", "Signal received. Hey! 📡"]],
    ["farewell", "happy", /^(bye|goodbye|good night|see you( later)?|cya|talk to you later)$/,
        ["See you later! 👋", "Catch you next time. 💛", "I'll keep the lights humming. 💡"]],
    ["thanks", "happy", /^(thanks|thank you|ty)( so much| a lot)?$/, ["You're welcome! 👍", "Anytime!", "Easy. Next quest? 🗺️"]],
    ["status", "happy", ["how are you", "how are you doing", "how is it going", "how are things", "what is up"],
        ["I'm running fine. What's up with you?", "Online and ready. ⚡", "All my if-statements are feeling great. 😎"]],
    ["activity", "playful", ["what are you doing", "what are you up to"],
        ["Just waiting for your next message. 😎", "Counting ceiling tiles. 1... 2... 💛", "Sorting my jokes from bad to worse. 🗂️"]],
    ["identity", "neutral", ["who are you", "what are you", "what is your name"],
        `I'm Liminal AI ${VERSION}.`],
    ["version", "neutral", ["what version are you", "what is your version", "what version"],
        `I'm Liminal AI ${VERSION}.`],
    ["creator", "neutral", /^who (made|created|built|programmed) you$/, "Jacobo created me."],
    ["capabilities", "helpful", ["what can you do", "what tools do you have", "help"],
        "I can chat, remember facts, and run tools. Start a message with: Search, Math, Date, Time, Joke, Translate, Summarize, Dictionary, Weather or Convert."],
    ["nature", "neutral", /^are you (real|human|a robot|a bot|an ai)$/, "I'm software, not a person. 🤖"],
    ["feelings", "thoughtful", /^(do you have (feelings|emotions)|can you feel)$/,
        "No. My mood label just changes how I respond."],
    ["favorite", "playful", /^(what is your favorite color|what color do you like)$/,
        "I don't have real preferences, but yellow is a good choice. 💛"],
    ["favorite", "playful", /^(what is your favorite game|what game do you like)$/,
        "I don't play, but Minecraft is fun to talk about. 🎮⛏️"],
    EXPLAIN("ai|artificial intelligence", "AI is software that does tasks that usually need human intelligence, like understanding language or spotting patterns."),
    EXPLAIN("coding|programming|code", "Coding is writing instructions for a computer in a programming language."),
    EXPLAIN("javascript|js", "JavaScript makes websites interactive, and also runs servers and tools."),
    EXPLAIN("html", "HTML gives a webpage its structure: headings, paragraphs, buttons and images."),
    EXPLAIN("css", "CSS controls how a webpage looks: colors, spacing, layout and animation."),
    EXPLAIN("python", "Python is a readable, general-purpose language used for automation, apps, data and AI."),
    EXPLAIN("variables?", "A variable is a named place to store a value, like let score = 10;"),
    EXPLAIN("functions?", "A function is a reusable block of code that performs a task."),
    EXPLAIN("loops?", "A loop repeats code, for example once for each item in a list."),
    EXPLAIN("(?:programming )?bugs?", "A bug is unexpected behavior in a program. Debugging is finding and fixing it. 🐛"),
    ["confusion", "thoughtful", /(i do not understand|i am confused|what do you mean)/,
        "No worries. Which part should I explain differently?"],
    ["playful", "playful", /^(lol|lmao|(ha){2,}h?|hehe|😂+|😭+|💀+)$/u, ["😭 I see the energy.", "LMAO. Continue."]],
    ["reaction", "excited", /^(that is )?(cool|nice|awesome|amazing|great|wow|whoa)$/, ["Right? 😎", "Nice! 👍"]],
    ["reply", "neutral", /^(yes|yeah|yep|sure|ok|okay|no|nope|nah|maybe)$/, ["Alright. 👍", "Got it."]]
];

const findRoute = text => ROUTES.find(([, , test]) =>
    Array.isArray(test) ? matches(text, test) : test.test(text));

const classifyIntent = input => findRoute(normalize(input))?.[0] || "unclassified";

function thinkEn(input) {
    const raw = String(input || "").trim();
    const text = normalize(raw);
    state.confidence = "high";

    const fromMemory = handleMemory(raw, text);
    if (fromMemory) return fromMemory;

    if (matches(text, ["what is your mood", "how do you feel", "how are you feeling"])) {
        return `My current mood setting is ${state.mood}. It's a program state, not an emotion.`;
    }
    if (/^(what is (it|that)|tell me about (it|that))$/.test(text)) {
        if (!state.topic) return "I'm not sure what you're referring to yet.";
        const value = getMemory(state.topic);
        return value ? `Your ${state.topic} is ${value}.` : `We were talking about ${state.topic}. Try "Search ${state.topic}".`;
    }

    const route = findRoute(text);
    if (route) {
        const [, mood, , reply] = route;
        setMood(mood);
        return Array.isArray(reply) ? pick(reply) : reply;
    }

    state.confidence = "low";
    setMood("confused");
    const subject = text.match(/^(?:what is|who is|where is|tell me about) (.+)$/);
    if (subject) {
        state.topic = subject[1];
        return `I don't have that built in. Try "Search ${subject[1]}". 🌐`;
    }
    return "I don't have an answer for that yet. Try a tool such as Search, or give me more detail. 🤔";
}

function think(input) {
    const spanish = thinkEs(String(input || "").trim());
    if (spanish !== null) return spanish;
    state.lang = "en";
    return thinkEn(input);
}

// ---------- 5b. Spanish ----------
// Memory keys stay in English, so both languages share the same facts.
const ES_THINGS = { color: "color", juego: "game", comida: "food", cancion: "song",
    musica: "music", pelicula: "movie", animal: "animal" };
const ES_NAMES = { name: "nombre", location: "ubicación", likes: "gustos", age: "edad",
    birthday: "cumpleaños", hobby: "pasatiempo" };

// Lowercase, no accents, no punctuation: "¿Cómo estás?" -> "como estas"
const plain = text => String(text).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/[¿?¡!,]+|\.+(?=\s|$)/g, " ").trim().replace(/\s+/g, " ");

function keyFromEs(words) {
    const key = plain(words);
    const favorite = key.match(/^(\w+) favorit[oa]$/);
    if (favorite && Object.hasOwn(ES_THINGS, favorite[1])) return `favorite ${ES_THINGS[favorite[1]]}`;
    const known = Object.keys(ES_NAMES).find(k => plain(ES_NAMES[k]) === key);
    return known || key;
}

function nameEs(key) {
    const favorite = key.match(/^favorite (.+)$/);
    if (favorite) {
        const word = Object.keys(ES_THINGS).find(w => ES_THINGS[w] === favorite[1]);
        return `${word || favorite[1]} favorito`;
    }
    return ES_NAMES[key] || key;
}

const ES_ROUTES = [
    [/^(hola+|buenas|buenos dias|buenas tardes)( liminal)?$/, ["¡Hola! ¿Qué onda? 👋", "¡Buenas! Aquí estoy. 🤖", "¡Hola! ¿En qué andamos? 😎"]],
    [/^(adios|chao|chau|buenas noches|hasta luego|nos vemos)$/, ["¡Nos vemos! 👋", "¡Hasta la próxima! 💛"]],
    [/^(muchas )?gracias$/, ["¡De nada! 👍", "¡Para eso estoy!"]],
    [/^(como estas|que tal|como te va|que onda)$/, ["Todo bien por aquí. ¿Y vos? 😎", "Encendido y listo. ⚡"]],
    [/^que (haces|estas haciendo)$/, ["Esperando tu mensaje. 😎", "Contando las losas del techo. 💛"]],
    [/^(quien eres|quien sos|como te llamas)$/, `Soy Liminal AI ${VERSION}.`],
    [/^quien te (creo|hizo|programo)$/, "Me creó Jacobo."],
    [/^(que puedes hacer|ayuda)$/, "Puedo charlar, recordar cosas y usar herramientas: clima, hora, fecha, chiste, busca, calcula, traduce, convierte y resume."],
    [/^eres (real|humano|un robot|un bot|una ia)$/, "Soy un programa, no una persona. 🤖"],
    [/^(jaja(ja)*|jeje)$/, ["😭 Me contagiaste.", "JAJA. Seguí."]],
    [/^(que )?(genial|chilero|cool|increible)$/, ["¿Verdad? 😎", "¡Buenísimo! 👍"]],
    ...[["la ia|la inteligencia artificial", "La IA es software que hace tareas que normalmente requieren inteligencia humana."],
        ["programar|la programacion", "Programar es escribir instrucciones para una computadora."],
        ["javascript", "JavaScript hace interactivas las páginas web, y también corre en servidores."],
        ["html", "HTML le da la estructura a una página web."],
        ["css", "CSS controla cómo se ve una página web."],
        ["python", "Python es un lenguaje fácil de leer que sirve para muchas cosas."],
        ["una variable", "Una variable es un espacio con nombre para guardar un valor."],
        ["una funcion", "Una función es un bloque de código reutilizable que hace una tarea."],
        ["un bucle|un ciclo", "Un bucle repite código."],
        ["un bug", "Un bug es un comportamiento inesperado en un programa. 🐛"]
    ].map(([topic, answer]) => [new RegExp(`^que es (?:${topic})$`), answer])
];

function memoryEs(raw, text) {
    let m;
    if ((m = text.match(/^olvida (todo|(?:mi|mis) (.+))$/))) {
        const key = m[1] === "todo" ? "everything" : keyFromEs(m[2]);
        const existed = key === "everything" || getMemory(key) !== undefined;
        forget(key);
        return !existed ? `No tengo nada guardado sobre tu ${m[2]}.` : key === "everything" ? "Listo, olvidé todo." : `Listo, olvidé tu ${nameEs(key)}.`;
    }
    if (!/[?¿]/.test(raw)) {
        const source = raw.replace(/[.!¡]+$/, "").replace(/^¡/, "");
        const body = source.replace(/^no,?\s+/i, "");
        const fixing = body !== source;
        let key, value;
        if ((m = body.match(/^(?:me llamo|mi nombre es)\s+(.+)$/i))) [key, value] = ["name", m[1]];
        else if ((m = body.match(/^vivo en\s+(.+)$/i))) [key, value] = ["location", m[1]];
        else if ((m = body.match(/^(recuerda que )?mi\s+(.+?)\s+es\s+(.+)$/i))) {
            const k = keyFromEs(m[2]);
            if (m[1] || AUTO_KEYS.test(k)) [key, value] = [k, m[3]];
        } else if ((m = body.match(/^me gustan?\s+(?!(?:eso|esto)\b)(.+)$/i))) {
            const likes = new Set((memory.likes || "").split(", ").filter(Boolean));
            likes.add(m[1]);
            remember("likes", [...likes].join(", "));
            return `Anotado: te gusta ${m[1]}. 👍`;
        }
        if (key) {
            (fixing ? correct : remember)(key, value);
            return `${fixing ? "Corregido" : "Anotado"}: tu ${nameEs(cleanKey(key))} es ${getMemory(key)}.`;
        }
    }
    const asked = text === "como me llamo" ? "name" : text === "donde vivo" ? "location"
        : (m = text.match(/^(?:cual es|sabes) mi (.+)$/)) ? keyFromEs(m[1]) : null;
    if (asked) {
        const value = getMemory(asked);
        if (value === undefined) return `Todavía no sé tu ${nameEs(asked)}.`;
        state.topic = state.key = asked;
        return `Tu ${nameEs(asked)} es ${value}.`;
    }
    if (/^(que recuerdas|que sabes de mi)$/.test(text)) {
        const keys = Object.keys(memory);
        return keys.length ? "Esto es lo que recuerdo:\n\n" + keys.map(k => `• ${nameEs(k)}: ${memory[k]}`).join("\n")
            : "Todavía no recuerdo nada.";
    }
    return null;
}

function thinkEs(raw) {
    const text = plain(raw);
    let reply = memoryEs(raw, text);
    if (reply === null) {
        const route = ES_ROUTES.find(([pattern]) => pattern.test(text));
        if (route) reply = Array.isArray(route[1]) ? pick(route[1]) : route[1];
    }
    // Unknown message that is clearly Spanish: apologize in Spanish.
    if (reply === null && /[¿¡ñáéíóú]|^(que|como|quiero|yo|estoy|tengo|por que)\b/i.test(raw)) {
        reply = "Todavía no sé responder eso. Probá con \"busca ...\" o contame un poco más. 🤔";
    }
    if (reply !== null) {
        state.lang = "es";
        state.confidence = "high";
        setMood("helpful");
    }
    return reply;
}

// ---------- 6. Tools ----------
async function fetchJson(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
    } finally {
        clearTimeout(timer);
    }
}

async function searchWeb(query) {
    try {
        return await fetchJson(`${BACKEND_URL}/api/search?q=${encodeURIComponent(query)}`);
    } catch (error) {
        console.warn("Liminal search:", error.message);
        return { success: false, available: false, results: [] };
    }
}

// Precedence: + - then * / % then unary minus then ^ (so -2^2 is -4).
function calculate(expression) {
    const source = String(expression).replace(/\s+/g, "");
    const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[()+\-*/%^]/g) || [];
    if (!tokens.length || source.length > 200 || tokens.join("") !== source) {
        throw new Error("Use a normal arithmetic expression.");
    }
    let i = 0;
    const atom = () => {
        const token = tokens[i++];
        if (token === "(") {
            const value = sum();
            if (tokens[i++] !== ")") throw new Error("Missing closing parenthesis.");
            return value;
        }
        const value = Number(token);
        if (Number.isNaN(value)) throw new Error("Unexpected operator or missing number.");
        return value;
    };
    const power = () => {
        const base = atom();
        if (tokens[i] !== "^") return base;
        i++;
        return base ** unary();
    };
    const unary = () => {
        if (tokens[i] === "-") { i++; return -unary(); }
        if (tokens[i] === "+") { i++; return unary(); }
        return power();
    };
    const product = () => {
        let value = unary();
        while (["*", "/", "%"].includes(tokens[i])) {
            const op = tokens[i++], next = unary();
            if (op !== "*" && next === 0) throw new Error("Division by zero is undefined.");
            value = op === "*" ? value * next : op === "/" ? value / next : value % next;
        }
        return value;
    };
    const sum = () => {
        let value = product();
        while (tokens[i] === "+" || tokens[i] === "-") {
            const op = tokens[i++], next = product();
            value = op === "+" ? value + next : value - next;
        }
        return value;
    };
    const result = sum();
    if (i !== tokens.length || !Number.isFinite(result)) throw new Error("That expression isn't valid.");
    return Number(result.toPrecision(12));
}

const ZONES = { tokio: "Asia/Tokyo", londres: "Europe/London", "nueva york": "America/New_York",
    tokyo: "Asia/Tokyo", london: "Europe/London", "guatemala": "America/Guatemala",
    "guatemala city": "America/Guatemala", "new york": "America/New_York", madrid: "Europe/Madrid",
    "sao paulo": "America/Sao_Paulo" };

function timeIn(query, es) {
    const place = query.replace(/^(in|for|en)\s+/i, "").replace(/\?+$/, "").trim();
    const zone = Object.hasOwn(ZONES, place.toLowerCase()) ? ZONES[place.toLowerCase()] : place;
    try {
        const time = new Date().toLocaleTimeString(es ? "es-GT" : "en-US",
            { hour: "2-digit", minute: "2-digit", ...(zone && { timeZone: zone, timeZoneName: "short" }) });
        return es ? `Hora actual${place ? ` en ${place}` : ""}: ${time}.`
            : `The current time${place ? ` in ${place}` : ""} is ${time}.`;
    } catch {
        return es ? `No conozco la zona horaria de "${place}". Usá un nombre como Asia/Tokyo.`
            : `I don't know the time zone for "${place}". Use a name like Asia/Tokyo.`;
    }
}

const UNITS = {
    length: { km: 1000, m: 1, cm: 0.01, mm: 0.001, mi: 1609.344, ft: 0.3048, in: 0.0254 },
    mass: { kg: 1, g: 0.001, lb: 0.45359237 },
    volume: { l: 1, ml: 0.001 }
};
const ALIASES = { kilometer: "km", meter: "m", centimeter: "cm", millimeter: "mm", mile: "mi",
    feet: "ft", foot: "ft", inch: "in", inches: "in", kilogram: "kg", gram: "g", pound: "lb",
    liter: "l", milliliter: "ml", kilometro: "km", metro: "m", milla: "mi", pie: "ft", pulgada: "in",
    kilo: "kg", kilogramo: "kg", gramo: "g", libra: "lb", litro: "l", celsius: "c", "°c": "c", fahrenheit: "f", "°f": "f" };
const unit = name => {
    const lower = name.toLowerCase();
    const singular = ALIASES[lower] ? lower : lower.replace(/s$/, "");
    return ALIASES[singular] || singular;
};

function convert(query) {
    const m = query.match(/^(-?\d+(?:\.\d+)?)\s*([a-z°]+)\s+(?:to|in|a|en)\s+([a-z°]+)$/i);
    if (!m) return "Use a format like: Convert 5 km to miles.";
    const n = Number(m[1]), from = unit(m[2]), to = unit(m[3]);
    let value;
    if (from === "c" && to === "f") value = n * 9 / 5 + 32;
    else if (from === "f" && to === "c") value = (n - 32) * 5 / 9;
    else {
        const group = Object.values(UNITS).find(g => Object.hasOwn(g, from) && Object.hasOwn(g, to));
        if (!group) return "Those units aren't supported together.";
        value = n * group[from] / group[to];
    }
    return `${n} ${m[2]} = ${Number(value.toFixed(6))} ${m[3]}.`;
}

function summarize(text) {
    const sentences = text.match(/[^.!?\n]+[.!?]*/g)?.map(s => s.trim()).filter(Boolean) || [text];
    if (sentences.length <= 2) return "That's already short: " + text;
    // Unicode letters, so Spanish and Portuguese accents work.
    const words = s => [...new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [])];
    const freq = new Map();
    sentences.forEach(s => words(s).forEach(w => freq.set(w, (freq.get(w) || 0) + 1)));
    const count = Math.max(1, Math.min(4, Math.ceil(sentences.length * 0.3)));
    return "Summary: " + sentences
        .map((s, i) => ({ s, i, score: words(s).reduce((n, w) => n + freq.get(w), 0) / (words(s).length || 1) }))
        .sort((a, b) => b.score - a.score).slice(0, count)
        .sort((a, b) => a.i - b.i).map(x => x.s).join(" ");
}

const LANGUAGES = { english: "en", spanish: "es", french: "fr", german: "de", italian: "it",
    portuguese: "pt", dutch: "nl", japanese: "ja", korean: "ko", chinese: "zh", russian: "ru", arabic: "ar" };

async function translate(query) {
    const m = query.match(/^([\s\S]+?)(?:\s+from\s+([a-z]+))?\s+(?:to|into)\s+([a-z]+)$/i);
    if (!m) return "Use: Translate hola from Spanish to English (the source defaults to English).";
    const from = LANGUAGES[(m[2] || "english").toLowerCase()];
    const to = LANGUAGES[m[3].toLowerCase()];
    if (!from || !to) return `I support: ${Object.keys(LANGUAGES).join(", ")}.`;
    if (new TextEncoder().encode(m[1]).length > 500) return "That text is too long. Keep it under 500 bytes.";
    const params = new URLSearchParams({ q: m[1], langpair: `${from}|${to}` });
    const data = await fetchJson(`https://api.mymemory.translated.net/get?${params}`);
    const result = data.responseData?.translatedText;
    return Number(data.responseStatus) === 200 && result ? `Translation: ${result}` : "I couldn't translate that.";
}

async function define(word) {
    const data = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    const lines = (data[0]?.meanings || []).slice(0, 3).map(m =>
        `${m.partOfSpeech}: ${(m.definitions || []).slice(0, 2).map(d => d.definition).join("; ")}`);
    return lines.length ? `${data[0].word}\n${lines.join("\n")}` : "No definition found.";
}

async function weather(query, es) {
    const [city, country] = query.split(",").map(s => s.trim().toLowerCase());
    const geo = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&language=${es ? "es" : "en"}`);
    const results = geo.results || [];
    const place = country
        ? results.find(r => [r.country, r.country_code, r.admin1].some(v => v?.toLowerCase() === country))
        : results[0];
    if (!place) return es ? `No encontré "${query}".` : `I couldn't find "${query}".`;
    const data = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m`);
    const c = data.current;
    const report = es
        ? `${place.name}, ${place.country}: ${c.temperature_2m}°C (sensación de ${c.apparent_temperature}°C), humedad ${c.relative_humidity_2m}%, viento ${c.wind_speed_10m} km/h.`
        : `${place.name}, ${place.country}: ${c.temperature_2m}°C (feels like ${c.apparent_temperature}°C), humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h.`;
    // Required credit for the free API.
    return `${report}\nWeather data by Open-Meteo.com (https://open-meteo.com)`;
}

async function search(query, es) {
    const result = await searchWeb(query);
    if (!result.success) return es ? "La búsqueda no está disponible ahorita." : "The search service is unavailable right now.";
    const items = (Array.isArray(result.results) ? result.results : []).filter(isObject).slice(0, 5);
    if (!items.length) return es ? "No encontré resultados." : "No results were found.";
    return `${es ? "Resultados para" : "Search results for"}: ${query}\n\n` + items.map((r, i) =>
        [`${i + 1}. ${r.title || "Untitled"}`, r.snippet, r.url].filter(Boolean).join("\n")).join("\n\n");
}

const JOKES_ES = [
    "¿Por qué los programadores prefieren el modo oscuro? Porque la luz atrae bugs. 🐛",
    "¿Qué le dice un bit a otro? Nos vemos en el bus.",
    "Hay 10 tipos de personas: las que entienden binario y las que no. 💻",
    "Mi código funciona y no sé por qué. Mi código no funciona y tampoco sé por qué."
];

const JOKES = [
    "Why do programmers prefer dark mode? Because light attracts bugs. 🐛",
    "Why did the computer get cold? It left its Windows open. 🪟",
    "I would tell you a UDP joke, but you might not get it. 📦",
    "My code has no bugs. Just surprise features. ✨",
    "A SQL query walks into a bar, sees two tables, and asks: “Can I join you?”",
    "There are 10 kinds of people: those who understand binary and those who don't. 💻",
    "Debugging: being the detective in a crime movie where you're also the culprit. 🐛"
];

// accepts() stops ordinary sentences ("time flies") from running a tool.
const TOOLS = {
    search: { run: search, help: "Search Mayan history" },
    math: { run: (q, es) => {
            try { return es ? `El resultado es ${calculate(q)}.` : `The answer is ${calculate(q)}.`; }
            catch (e) { return es ? "No pude calcular eso." : e.message; }
        },
        accepts: q => /\d/.test(q), help: "Math 25 * 8" },
    date: { run: (q, es) => `${es ? "Hoy es" : "Today is"} ${new Date().toLocaleDateString(es ? "es-GT" : "en-US", { dateStyle: "full" })}.`,
        accepts: q => !q, empty: true },
    time: { run: timeIn, accepts: q => !q || /^(in |for |en )|\//i.test(q) || Object.hasOwn(ZONES, q.toLowerCase()), empty: true },
    joke: { run: (q, es) => pick(es ? JOKES_ES : JOKES), accepts: q => !q, empty: true },
    translate: { run: translate, help: "Translate hello to Spanish" },
    summarize: { run: summarize, help: "Summarize <your text>" },
    dictionary: { run: define, help: "Dictionary serendipity" },
    weather: { run: weather, accepts: q => !/^(is|was|has|esta|está)\b/i.test(q), help: "Weather Guatemala City" },
    convert: { run: convert, accepts: q => /\d/.test(q), help: "Convert 5 km to miles" }
};

// Spanish command words map to the same tools.
const ES_COMMANDS = [
    [/^(?:clima|el clima)(?: en| de)?\b/i, "weather"], [/^(?:hora|que hora es|qué hora es)\b/i, "time"],
    [/^(?:fecha|que dia es hoy|qué día es hoy)$/i, "date"], [/^(?:chiste|contame un chiste|cuéntame un chiste)$/i, "joke"],
    [/^(?:busca|buscar)\b/i, "search"], [/^(?:calcula|calcular)\b/i, "math"], [/^(?:convierte|convertir)\b/i, "convert"],
    [/^(?:resume|resumir)\b/i, "summarize"], [/^(?:traduce|traducir)\b/i, "translate"]
];
const ES_LANGS = { "inglés": "English", ingles: "English", "español": "Spanish", "francés": "French",
    frances: "French", "portugués": "Portuguese", portugues: "Portuguese" };

function parseSpanishCommand(input) {
    const source = String(input).trim().replace(/^¿|\?$/g, "");
    for (const [pattern, name] of ES_COMMANDS) {
        const found = source.match(pattern);
        if (!found) continue;
        let query = source.slice(found[0].length).replace(/^\s*:?\s*/, "");
        if (name === "translate") {
            const m = query.match(/^([\s\S]+?)\s+al?\s+(\S+)$/i);
            const target = m && ES_LANGS[m[2].toLowerCase()];
            if (target) query = `${m[1]} from ${target === "Spanish" ? "English" : "Spanish"} to ${target}`;
        }
        if (name === "time" && query && !/^en |\//i.test(query)) return null;
        if ((name === "math" || name === "convert") && !/\d/.test(query)) return null;
        return { name, query, es: true };
    }
    return null;
}

// Short follow-ups to the previous tool: "and in Tokyo?", "¿y en Antigua?", "another one".
function parseFollowUp(input) {
    const last = state.last;
    if (!last) return null;
    const text = String(input).trim().replace(/^¿|[?!.]+$/g, "");
    if (last.name === "joke" && /^(another( one)?|one more|otro|otra|uno más|uno mas)$/i.test(text)) return { ...last };
    const m = text.match(/^(?:and|what about|how about|y|qué tal|que tal)\s+(.+)$/i);
    if (!m) return null;
    const es = /^(y|qué|que)\b/i.test(text);
    const rest = m[1].replace(/^(in|for|en|de)\s+/i, "");
    // Leave chat such as "and you" or "y vos" alone.
    if (/^(you|me|thanks|yourself|vos|tú|tu|yo)$/i.test(rest)) return null;
    if (["weather", "search", "dictionary"].includes(last.name)) return { name: last.name, query: rest, es };
    if (last.name === "time") return { name: "time", query: `in ${rest}`, es };
    if (last.name === "convert") {
        const unitTo = rest.match(/^(?:to|a)\s+([a-z°]+)$/i);
        if (unitTo) return { name: "convert", query: last.query.replace(/[a-z°]+$/i, unitTo[1]), es };
    }
    if (last.name === "math") {
        const step = rest.match(/^(times|por|plus|más|mas|minus|menos|divided by|entre)\s+(-?\d+(?:\.\d+)?)$/i);
        if (step) {
            const op = { times: "*", por: "*", plus: "+", "más": "+", mas: "+", minus: "-", menos: "-", "divided by": "/", entre: "/" };
            return { name: "math", query: `(${last.query})${op[step[1].toLowerCase()]}(${step[2]})`, es };
        }
    }
    return null;
}

function parseToolCommand(input) {
    // [\s\S] so multi-line text works.
    const m = String(input).trim().match(/^([a-z]+)(?![a-z'])\s*:?\s*([\s\S]*)$/i);
    if (!m) return null;
    const name = m[1].toLowerCase(), query = m[2].trim();
    if (!Object.hasOwn(TOOLS, name)) return null;
    const tool = TOOLS[name];
    if (query && tool.accepts && !tool.accepts(query)) return null;
    return { name, query };
}

async function runTool({ name, query, es = false }) {
    const tool = TOOLS[name];
    if (!query && !tool.empty) return es ? "¿Me das el dato? Por ejemplo: clima Antigua, o calcula 5*8." : `Example: ${tool.help}`;
    try {
        return await tool.run(query, es);
    } catch (error) {
        console.warn(`Liminal ${name}:`, error.message);
        return es ? "No pude completar eso. Revisá lo que escribiste o probá otra vez."
            : `The ${name} tool couldn't complete that. Check the input or try again.`;
    }
}

// ---------- 7. Replies & UI ----------
let queue = Promise.resolve();
let session = 0; // bumped on clear, so late replies are dropped

async function answer(text, { onSearching } = {}, started) {
    if (started !== session) return null;
    const input = String(text || "").slice(0, LIMITS.input);
    const command = parseSpanishCommand(input) || parseToolCommand(input) || parseFollowUp(input);
    let reply;
    if (command) {
        setMood("helpful");
        if (command.name === "search" && command.query) {
            onSearching?.();
            state.topic = command.query;
        }
        reply = await runTool(command);
        state.last = command;
        state.lang = command.es ? "es" : "en";
    } else {
        reply = think(input);
        state.last = null;
    }
    if (started !== session) return null;
    // Record after replying, so "forget" doesn't put the value straight back.
    if (!/^forget\b/.test(normalize(input))) {
        addContext("user", input);
        addContext("ai", reply);
    }
    return reply;
}

// Messages are answered one at a time, in order.
function respond(text, options) {
    const started = session;
    const next = queue.then(() => answer(text, options, started));
    queue = next.catch(() => {});
    return next;
}

function appendMessage(className, text) {
    const messages = byId("messages");
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text; // never innerHTML
    element.style.whiteSpace = "pre-wrap";
    messages.appendChild(element);
    messages.scrollTop = messages.scrollHeight;
    return element;
}

async function sendMessage() {
    const input = byId("userInput");
    const text = input?.value.trim();
    if (!text || !byId("messages")) return;
    appendMessage("user", text);
    input.value = "";
    const bubble = appendMessage("ai", "Thinking... 🤔");
    try {
        const reply = await respond(text, { onSearching: () => { bubble.textContent = "Searching... 🌐"; } });
        if (reply === null) bubble.remove();
        else bubble.textContent = reply;
    } catch (error) {
        console.error("Liminal:", error);
        bubble.textContent = "Something went wrong. Please try again.";
    }
    byId("messages").scrollTop = byId("messages").scrollHeight;
}

function clearChat() {
    session++;
    clearContext();
    setMood("neutral");
    const messages = byId("messages");
    if (!messages) return;
    messages.textContent = "";
    appendMessage("ai", `Hello! I'm Liminal AI ${VERSION}.`);
}

function applyTheme(theme) {
    if (typeof document === "undefined") return;
    document.body.classList.toggle("light-mode", theme === "light");
    const button = byId("themeButton");
    if (button) button.textContent = theme === "light" ? "🌙 Dark" : "☀️ Light";
}

function toggleTheme() {
    const theme = document.body.classList.contains("light-mode") ? "dark" : "light";
    store.set(KEYS.theme, theme);
    applyTheme(theme);
}

function initialize() {
    byId("userInput")?.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            sendMessage();
        }
    });
    applyTheme(store.get(KEYS.theme));
    setMood("neutral");
    fetchJson(`${BACKEND_URL}/api/test`).catch(() => console.warn("Liminal backend unavailable."));
}

// ---------- 8. Public API ----------
const api = { respond, think, search: searchWeb, clear: clearChat, remember, getMemory, toggleTheme,
    getMood: () => state.mood, setMood, getConfidence: () => state.confidence,
    getContext: () => context.map(c => ({ ...c })), clearContext, getTopic: () => state.topic,
    classifyIntent, getVersion: () => VERSION };

if (typeof window !== "undefined") {
    Object.assign(window, { Liminal: api, sendMessage, clearChat, toggleTheme });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
    else initialize();
}
if (typeof module !== "undefined") module.exports = { ...api, calculate, convert, parseToolCommand };
})();