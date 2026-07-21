"use strict";

/*
=====================================================
MALIPAY — SERVEUR DE TRADUCTION
Google Cloud Translation Advanced v3

Fonctions disponibles :
- Vérification du serveur
- Liste dynamique des langues
- Détection automatique d’une langue
- Traduction d’un ou plusieurs textes
- Cache temporaire des traductions
- Protection contre les requêtes abusives
=====================================================
*/

require("dotenv").config();

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const cors = require("cors");

const {
  TranslationServiceClient
} = require("@google-cloud/translate").v3;

/*
=====================================================
CONFIGURATION GÉNÉRALE
=====================================================
*/

const app = express();

const PORT =
  Number(process.env.PORT) || 3000;

const PROJECT_ID =
  String(
    process.env.GOOGLE_CLOUD_PROJECT_ID || ""
  ).trim();

const LOCATION =
  String(
    process.env.GOOGLE_CLOUD_LOCATION || "global"
  ).trim();

const NODE_ENV =
  String(
    process.env.NODE_ENV || "development"
  )
    .trim()
    .toLowerCase();

const PARENT =
  `projects/${PROJECT_ID}/locations/${LOCATION}`;

/*
=====================================================
LIMITES INTERNES MALIPAY

Ce sont nos propres protections.
=====================================================
*/

const MAX_TEXTS_PER_REQUEST = 50;

const MAX_CHARACTERS_PER_TEXT = 5000;

const MAX_TOTAL_CHARACTERS = 30000;

const MAX_LANGUAGE_CODE_LENGTH = 20;

const TRANSLATION_CACHE_TTL =
  24 * 60 * 60 * 1000;

const LANGUAGE_CACHE_TTL =
  24 * 60 * 60 * 1000;

const MAX_TRANSLATION_CACHE_ENTRIES = 5000;

const RATE_LIMIT_WINDOW =
  60 * 1000;

const RATE_LIMIT_MAX_REQUESTS = 120;

/*
=====================================================
VALIDATION DE LA CONFIGURATION
=====================================================
*/

if (!PROJECT_ID) {
  console.error(
    "❌ GOOGLE_CLOUD_PROJECT_ID est absent."
  );

  process.exit(1);
}

if (!LOCATION) {
  console.error(
    "❌ GOOGLE_CLOUD_LOCATION est absent."
  );

  process.exit(1);
}

/*
=====================================================
AUTHENTIFICATION GOOGLE CLOUD

Méthode locale :
GOOGLE_APPLICATION_CREDENTIALS

Méthode Render :
GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON
=====================================================
*/

function createTranslationClient() {
  const serviceAccountJson =
    String(
      process.env
        .GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON ||
      ""
    ).trim();

  /*
  ===============================================
  PRODUCTION RENDER
  ===============================================
  */

  if (serviceAccountJson) {
    let serviceAccount;

    try {
      serviceAccount =
        JSON.parse(serviceAccountJson);

    } catch (error) {
      console.error(
        "❌ GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON n’est pas un JSON valide."
      );

      console.error(
        "Détail :",
        error.message
      );

      process.exit(1);
    }

    validateServiceAccount(
      serviceAccount,
      "Render"
    );

    console.log(
      `✅ Authentification Google chargée depuis Render : ${serviceAccount.client_email}`
    );

    return new TranslationServiceClient({
      projectId: PROJECT_ID,

      credentials: {
        client_email:
          serviceAccount.client_email,

        private_key:
          serviceAccount.private_key
      }
    });
  }

  /*
  ===============================================
  DÉVELOPPEMENT LOCAL
  ===============================================
  */

  const configuredCredentialsPath =
    String(
      process.env
        .GOOGLE_APPLICATION_CREDENTIALS ||
      ""
    ).trim();

  if (!configuredCredentialsPath) {
    console.error(
      "❌ Aucune authentification Google Cloud n’est configurée."
    );

    console.error(
      "Local : GOOGLE_APPLICATION_CREDENTIALS"
    );

    console.error(
      "Render : GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON"
    );

    process.exit(1);
  }

  const absoluteCredentialsPath =
    path.isAbsolute(configuredCredentialsPath)
      ? configuredCredentialsPath
      : path.resolve(
          __dirname,
          configuredCredentialsPath
        );

  if (
    !fs.existsSync(
      absoluteCredentialsPath
    )
  ) {
    console.error(
      "❌ Le fichier Google Cloud local est introuvable."
    );

    console.error(
      "Chemin recherché :",
      absoluteCredentialsPath
    );

    process.exit(1);
  }

  let localServiceAccount;

  try {
    const rawServiceAccount =
      fs.readFileSync(
        absoluteCredentialsPath,
        "utf8"
      );

    localServiceAccount =
      JSON.parse(rawServiceAccount);

  } catch (error) {
    console.error(
      "❌ Le fichier Google Cloud local est illisible."
    );

    console.error(
      "Détail :",
      error.message
    );

    process.exit(1);
  }

  validateServiceAccount(
    localServiceAccount,
    "local"
  );

  process.env.GOOGLE_APPLICATION_CREDENTIALS =
    absoluteCredentialsPath;

  console.log(
    `✅ Authentification Google chargée depuis le fichier local : ${localServiceAccount.client_email}`
  );

  return new TranslationServiceClient({
    projectId: PROJECT_ID
  });
}

function validateServiceAccount(
  serviceAccount,
  source
) {
  if (
    !serviceAccount ||
    serviceAccount.type !==
      "service_account" ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    console.error(
      `❌ Le compte de service Google Cloud ${source} est incomplet.`
    );

    process.exit(1);
  }

  if (
    serviceAccount.project_id &&
    serviceAccount.project_id !==
      PROJECT_ID
  ) {
    console.error(
      `❌ Le compte de service ${source} n’appartient pas au projet ${PROJECT_ID}.`
    );

    process.exit(1);
  }
}

const translationClient =
  createTranslationClient();

/*
=====================================================
CORS
=====================================================
*/

function getAllowedOrigins() {
  const configuredOrigins =
    String(
      process.env.ALLOWED_ORIGINS || ""
    )
      .split(",")
      .map(origin => origin.trim())
      .filter(Boolean);

  const defaultOrigins = [
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://diarraweb.github.io"
  ];

  return new Set([
    ...defaultOrigins,
    ...configuredOrigins
  ]);
}

const allowedOrigins =
  getAllowedOrigins();

const corsOptions = {
  origin(origin, callback) {
    /*
    Autorise :
    - les requêtes sans Origin ;
    - les outils de test ;
    - les origines explicitement permises.
    */

    if (
      !origin ||
      allowedOrigins.has(origin)
    ) {
      return callback(null, true);
    }

    return callback(
      new Error(
        "Cette origine n’est pas autorisée par le serveur MaliPay Translation."
      )
    );
  },

  methods: [
    "GET",
    "POST",
    "OPTIONS"
  ],

  allowedHeaders: [
    "Content-Type",
    "Authorization"
  ],

  optionsSuccessStatus: 204
};

/*
=====================================================
MIDDLEWARES EXPRESS
=====================================================
*/

app.disable("x-powered-by");

app.use(cors(corsOptions));

app.options(
  /.*/,
  cors(corsOptions)
);

app.use(
  express.json({
    limit: "200kb",
    strict: true
  })
);

/*
=====================================================
PROTECTION SIMPLE CONTRE LES ABUS
=====================================================
*/

const requestCounters =
  new Map();

function getClientIdentifier(req) {
  return String(
    req.headers["x-forwarded-for"] ||
    req.ip ||
    "unknown"
  )
    .split(",")[0]
    .trim();
}

function translationRateLimiter(
  req,
  res,
  next
) {
  const clientId =
    getClientIdentifier(req);

  const now =
    Date.now();

  let counter =
    requestCounters.get(clientId);

  if (
    !counter ||
    now - counter.startedAt >
      RATE_LIMIT_WINDOW
  ) {
    counter = {
      startedAt: now,
      count: 0
    };
  }

  counter.count += 1;

  requestCounters.set(
    clientId,
    counter
  );

  if (
  counter.count >
  RATE_LIMIT_MAX_REQUESTS
) {
  const elapsedTime =
    now - counter.startedAt;

  const remainingTime =
    Math.max(
      1,
      Math.ceil(
        (
          RATE_LIMIT_WINDOW -
          elapsedTime
        ) / 1000
      )
    );

  /*
  Le dashboard pourra lire cet en-tête
  et attendre la bonne durée avant de recommencer.
  */
  res.set(
    "Retry-After",
    String(remainingTime)
  );

  return res.status(429).json({
    ok: false,

    status:
      429,

    retryAfter:
      remainingTime,

    error:
      `Trop de demandes de traduction. Réessaie dans ${remainingTime} secondes.`
  });
}

  return next();
}

app.use(
  "/api/translation",
  translationRateLimiter
);

/*
=====================================================
NETTOYAGE AUTOMATIQUE DU RATE LIMITER
=====================================================
*/

setInterval(() => {
  const now =
    Date.now();

  for (
    const [
      clientId,
      counter
    ] of requestCounters
  ) {
    if (
      now - counter.startedAt >
      RATE_LIMIT_WINDOW * 2
    ) {
      requestCounters.delete(
        clientId
      );
    }
  }
}, RATE_LIMIT_WINDOW).unref();

/*
=====================================================
CACHE TEMPORAIRE
=====================================================
*/

const translationCache =
  new Map();

const languagesCache =
  new Map();

/*
=====================================================
REQUÊTES DE TRADUCTION EN COURS

Empêche plusieurs appels Google simultanés pour
exactement la même traduction.

Exemple :
- deux utilisateurs demandent "Envoyer" en anglais ;
- le premier appel interroge Google ;
- le second attend le même résultat.
=====================================================
*/

const pendingTranslationRequests =
  new Map();

function createTranslationCacheKey({
  text,
  sourceLanguage,
  targetLanguage,
  mimeType
}) {
  const value =
    JSON.stringify({
      text,
      sourceLanguage:
        sourceLanguage || "auto",
      targetLanguage,
      mimeType
    });

  return crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");
}

function getValidCacheValue(
  cache,
  key,
  ttl
) {
  const entry =
    cache.get(key);

  if (!entry) {
    return null;
  }

  if (
    Date.now() - entry.createdAt >
    ttl
  ) {
    cache.delete(key);

    return null;
  }

  return entry.value;
}

function saveTranslationCache(
  key,
  value
) {
  if (
    translationCache.size >=
    MAX_TRANSLATION_CACHE_ENTRIES
  ) {
    const oldestKey =
      translationCache
        .keys()
        .next()
        .value;

    if (oldestKey) {
      translationCache.delete(
        oldestKey
      );
    }
  }

  translationCache.set(key, {
    createdAt: Date.now(),
    value
  });
}

/*
=====================================================
NETTOYAGE AUTOMATIQUE DES CACHES

Les anciennes entrées sont supprimées régulièrement,
même lorsqu’elles ne sont plus consultées.
=====================================================
*/

function cleanupExpiredCacheEntries(
  cache,
  ttl
) {
  const now =
    Date.now();

  let deletedEntries =
    0;

  for (
    const [
      key,
      entry
    ] of cache
  ) {
    if (
      !entry ||
      now -
        Number(entry.createdAt || 0) >
        ttl
    ) {
      cache.delete(key);

      deletedEntries += 1;
    }
  }

  return deletedEntries;
}

const cacheCleanupInterval =
  setInterval(
    () => {
      const removedTranslations =
        cleanupExpiredCacheEntries(
          translationCache,
          TRANSLATION_CACHE_TTL
        );

      const removedLanguages =
        cleanupExpiredCacheEntries(
          languagesCache,
          LANGUAGE_CACHE_TTL
        );

      /*
      Ce journal apparaît uniquement lorsqu’une
      véritable suppression a été effectuée.
      */
      if (
        removedTranslations > 0 ||
        removedLanguages > 0
      ) {
        console.log(
          "🧹 Nettoyage des caches MaliPay :",
          {
            traductionsSupprimées:
              removedTranslations,

            languesSupprimées:
              removedLanguages,

            traductionsRestantes:
              translationCache.size,

            languesRestantes:
              languagesCache.size
          }
        );
      }
    },

    60 * 60 * 1000
  );

cacheCleanupInterval.unref();

/*
=====================================================
TRADUCTION GOOGLE MUTUALISÉE

Une même traduction déjà en cours n’est jamais
envoyée une deuxième fois à Google Cloud.
=====================================================
*/

async function translateOneTextWithSharedRequest({
  text,
  sourceLanguage,
  targetLanguage,
  mimeType
}) {
  const cacheKey =
    createTranslationCacheKey({
      text,
      sourceLanguage,
      targetLanguage,
      mimeType
    });

  /*
  Vérifier une dernière fois le cache.
  */
  const cachedResult =
    getValidCacheValue(
      translationCache,
      cacheKey,
      TRANSLATION_CACHE_TTL
    );

  if (cachedResult) {
    return {
      ...cachedResult,
      fromCache: true
    };
  }

  /*
  Une traduction identique est déjà en cours.
  Attendre son résultat au lieu de rappeler Google.
  */
  if (
    pendingTranslationRequests.has(
      cacheKey
    )
  ) {
    const pendingResult =
      await pendingTranslationRequests.get(
        cacheKey
      );

    return {
      ...pendingResult,
      fromCache: false,
      sharedRequest: true
    };
  }

  const translationPromise =
    (async () => {
      try {
        const request = {
          parent:
            PARENT,

          contents: [
            text
          ],

          mimeType,

          targetLanguageCode:
            targetLanguage
        };

        if (sourceLanguage) {
          request.sourceLanguageCode =
            sourceLanguage;
        }

        const [response] =
          await translationClient
            .translateText(request);

        const translation =
          response.translations?.[0];

        if (
          !translation ||
          typeof translation
            .translatedText !==
            "string"
        ) {
          throw new Error(
            "Google Cloud n’a retourné aucune traduction."
          );
        }

        const result = {
          originalText:
            text,

          translatedText:
            translation.translatedText ||
            text,

          detectedLanguage:
            translation
              .detectedLanguageCode ||
            sourceLanguage ||
            "",

          sourceLanguage:
            sourceLanguage ||
            translation
              .detectedLanguageCode ||
            "",

          targetLanguage,

          fromCache:
            false,

          sharedRequest:
            false,

          skipped:
            false
        };

        saveTranslationCache(
          cacheKey,
          result
        );

        return result;

      } finally {
        pendingTranslationRequests.delete(
          cacheKey
        );
      }
    })();

  pendingTranslationRequests.set(
    cacheKey,
    translationPromise
  );

  return await translationPromise;
}

/*
=====================================================
FONCTIONS DE NORMALISATION
=====================================================
*/

function normalizeLanguageCode(
  value
) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function isValidLanguageCode(
  value
) {
  if (!value) {
    return false;
  }

  if (
    value.length >
    MAX_LANGUAGE_CODE_LENGTH
  ) {
    return false;
  }

  return /^[a-z]{2,3}([_-][a-z0-9]{2,8})*$/i
    .test(value);
}

function normalizeText(
  value
) {
  if (
    typeof value !== "string"
  ) {
    return "";
  }

  return value.trim();
}

function normalizeMimeType(
  value
) {
  const mimeType =
    String(
      value || "text/plain"
    )
      .trim()
      .toLowerCase();

  if (
    mimeType === "text/html"
  ) {
    return "text/html";
  }

  return "text/plain";
}

/*
=====================================================
VALIDATION DES DEMANDES DE TRADUCTION
=====================================================
*/

function validateTranslateRequest(
  body
) {
  const targetLanguage =
    normalizeLanguageCode(
      body?.targetLanguage
    );

  const sourceLanguage =
    normalizeLanguageCode(
      body?.sourceLanguage
    );

  const mimeType =
    normalizeMimeType(
      body?.mimeType
    );

  let texts = [];

  if (
    Array.isArray(body?.texts)
  ) {
    texts =
      body.texts.map(
        normalizeText
      );

  } else if (
    typeof body?.text ===
    "string"
  ) {
    texts = [
      normalizeText(body.text)
    ];
  }

  if (
    !targetLanguage ||
    !isValidLanguageCode(
      targetLanguage
    )
  ) {
    return {
      valid: false,
      status: 400,
      error:
        "La langue cible est absente ou invalide."
    };
  }

  if (
    sourceLanguage &&
    !isValidLanguageCode(
      sourceLanguage
    )
  ) {
    return {
      valid: false,
      status: 400,
      error:
        "La langue source est invalide."
    };
  }

  if (
    texts.length === 0
  ) {
    return {
      valid: false,
      status: 400,
      error:
        "Aucun texte à traduire n’a été fourni."
    };
  }

  if (
    texts.length >
    MAX_TEXTS_PER_REQUEST
  ) {
    return {
      valid: false,
      status: 400,
      error:
        `Maximum autorisé : ${MAX_TEXTS_PER_REQUEST} textes par requête.`
    };
  }

  const emptyTextIndex =
    texts.findIndex(
      text => !text
    );

  if (
    emptyTextIndex !== -1
  ) {
    return {
      valid: false,
      status: 400,
      error:
        `Le texte numéro ${emptyTextIndex + 1} est vide.`
    };
  }

  const longTextIndex =
    texts.findIndex(
      text =>
        text.length >
        MAX_CHARACTERS_PER_TEXT
    );

  if (
    longTextIndex !== -1
  ) {
    return {
      valid: false,
      status: 400,
      error:
        `Le texte numéro ${longTextIndex + 1} dépasse ${MAX_CHARACTERS_PER_TEXT} caractères.`
    };
  }

  const totalCharacters =
    texts.reduce(
      (
        total,
        text
      ) =>
        total +
        text.length,
      0
    );

  if (
    totalCharacters >
    MAX_TOTAL_CHARACTERS
  ) {
    return {
      valid: false,
      status: 400,
      error:
        `La requête dépasse ${MAX_TOTAL_CHARACTERS} caractères au total.`
    };
  }

  return {
    valid: true,
    texts,
    targetLanguage,
    sourceLanguage,
    mimeType
  };
}

/*
=====================================================
PAGE D’ACCUEIL
=====================================================
*/

app.get("/", (req, res) => {
  res.status(200).json({
    ok: true,

    service:
      "MaliPay Translation Server",

    provider:
      "Google Cloud Translation v3",

    message:
      "Le serveur de traduction fonctionne correctement.",

    routes: {
      health:
        "/api/translation/health",

      languages:
        "/api/translation/languages?displayLanguageCode=fr",

      detect:
        "/api/translation/detect",

      translate:
        "/api/translation/translate",

      test:
        "/api/translation/test"
    }
  });
});

/*
=====================================================
ROUTE DE SANTÉ
=====================================================
*/

app.get(
  "/api/translation/health",
  (req, res) => {
    res.status(200).json({
      ok: true,

      service:
        "MaliPay Translation Server",

      provider:
        "Google Cloud Translation v3",

      environment:
        NODE_ENV,

      projectId:
        PROJECT_ID,

      location:
        LOCATION,

            translationCacheEntries:
        translationCache.size,

      languagesCacheEntries:
        languagesCache.size,

      pendingTranslationRequests:
        pendingTranslationRequests.size,

      limits: {
        maximumTextsPerRequest:
          MAX_TEXTS_PER_REQUEST,

        maximumCharactersPerText:
          MAX_CHARACTERS_PER_TEXT,

        maximumTotalCharacters:
          MAX_TOTAL_CHARACTERS,

        maximumRequestsPerMinute:
          RATE_LIMIT_MAX_REQUESTS
      },

      timestamp:
        new Date().toISOString()
    });
  }
);

/*
=====================================================
LISTE DYNAMIQUE DES LANGUES

Exemple :
GET /api/translation/languages
GET /api/translation/languages?displayLanguageCode=fr
=====================================================
*/

app.get(
  "/api/translation/languages",
  async (req, res) => {
    try {
      const requestedDisplayLanguage =
        normalizeLanguageCode(
          req.query
            .displayLanguageCode ||
          "fr"
        );

      const displayLanguageCode =
        isValidLanguageCode(
          requestedDisplayLanguage
        )
          ? requestedDisplayLanguage
          : "fr";

      const cacheKey =
        `languages:${displayLanguageCode}`;

      const cachedLanguages =
        getValidCacheValue(
          languagesCache,
          cacheKey,
          LANGUAGE_CACHE_TTL
        );

      if (cachedLanguages) {
        return res.status(200).json({
          ok: true,

          fromCache: true,

          displayLanguageCode,

          count:
            cachedLanguages.length,

          languages:
            cachedLanguages
        });
      }

      const [response] =
        await translationClient
          .getSupportedLanguages({
            parent: PARENT,

            displayLanguageCode
          });

      const languages =
        (
          response.languages || []
        )
          .filter(
            language =>
              language.languageCode &&
              language.supportTarget
          )
          .map(language => ({
            code:
              language.languageCode,

            name:
              language.displayName ||
              language.languageCode,

            supportsSource:
              Boolean(
                language.supportSource
              ),

            supportsTarget:
              Boolean(
                language.supportTarget
              )
          }))
          .sort(
            (
              firstLanguage,
              secondLanguage
            ) =>
              firstLanguage.name
                .localeCompare(
                  secondLanguage.name,
                  displayLanguageCode,
                  {
                    sensitivity:
                      "base"
                  }
                )
          );

      languagesCache.set(
        cacheKey,
        {
          createdAt:
            Date.now(),

          value:
            languages
        }
      );

      return res.status(200).json({
        ok: true,

        fromCache: false,

        displayLanguageCode,

        count:
          languages.length,

        languages
      });

    } catch (error) {
      console.error(
        "❌ Erreur lors du chargement des langues :",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "Impossible de charger les langues disponibles.",

        details:
          NODE_ENV ===
          "development"
            ? error.message
            : undefined
      });
    }
  }
);

/*
=====================================================
DÉTECTION AUTOMATIQUE DE LA LANGUE

POST /api/translation/detect

{
  "text": "Bonjour MaliPay"
}
=====================================================
*/

app.post(
  "/api/translation/detect",
  async (req, res) => {
    try {
      const text =
        normalizeText(
          req.body?.text
        );

      const mimeType =
        normalizeMimeType(
          req.body?.mimeType
        );

      if (!text) {
        return res.status(400).json({
          ok: false,

          error:
            "Le texte à analyser est obligatoire."
        });
      }

      if (
        text.length >
        MAX_CHARACTERS_PER_TEXT
      ) {
        return res.status(400).json({
          ok: false,

          error:
            `Le texte dépasse ${MAX_CHARACTERS_PER_TEXT} caractères.`
        });
      }

      const [response] =
        await translationClient
          .detectLanguage({
            parent: PARENT,

            content:
              text,

            mimeType
          });

      const detections =
        (
          response.languages || []
        ).map(language => ({
          languageCode:
            language.languageCode ||
            "",

          confidence:
            Number(
              language.confidence ||
              0
            )
        }));

      if (
        detections.length === 0
      ) {
        throw new Error(
          "Google Cloud n’a détecté aucune langue."
        );
      }

      return res.status(200).json({
        ok: true,

        text,

        detectedLanguage:
          detections[0]
            .languageCode,

        confidence:
          detections[0]
            .confidence,

        detections
      });

    } catch (error) {
      console.error(
        "❌ Erreur de détection de langue :",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "La détection de langue a échoué.",

        details:
          NODE_ENV ===
          "development"
            ? error.message
            : undefined
      });
    }
  }
);

/*
=====================================================
TRADUCTION D’UN OU PLUSIEURS TEXTES

POST /api/translation/translate

Un texte :
{
  "text": "Changer la langue",
  "sourceLanguage": "fr",
  "targetLanguage": "en"
}

Plusieurs textes :
{
  "texts": [
    "Profil",
    "Déconnexion",
    "Changer la langue"
  ],
  "sourceLanguage": "fr",
  "targetLanguage": "en"
}
=====================================================
*/

app.post(
  "/api/translation/translate",
  async (req, res) => {
    const validation =
      validateTranslateRequest(
        req.body
      );

    if (!validation.valid) {
      return res
        .status(validation.status)
        .json({
          ok: false,

          error:
            validation.error
        });
    }

    const {
      texts,
      targetLanguage,
      sourceLanguage,
      mimeType
    } = validation;

    try {
      /*
      Si la langue source et la langue cible
      sont identiques, aucun appel Google.
      */

      if (
        sourceLanguage &&
        sourceLanguage ===
          targetLanguage
      ) {
        const unchangedResults =
          texts.map(text => ({
            originalText:
              text,

            translatedText:
              text,

            detectedLanguage:
              sourceLanguage,

            sourceLanguage,

            targetLanguage,

            fromCache:
              false,

            skipped:
              true
          }));

        const singleUnchangedResult =
  unchangedResults.length === 1
    ? unchangedResults[0]
    : null;

const unchangedTexts =
  unchangedResults.map(result =>
    String(
      result?.translatedText || ""
    )
  );

return res.status(200).json({
  ok: true,

  count:
    unchangedResults.length,

  translatedText:
    singleUnchangedResult
      ?.translatedText || "",

  translatedTexts:
    unchangedTexts,

  translations:
    unchangedResults,

  results:
    unchangedResults,

  translation:
    singleUnchangedResult
});
      }

            const results =
        new Array(texts.length);

      /*
      Regroupe les occurrences identiques.

      Exemple :
      si "Confirmer" apparaît trois fois dans le lot,
      Google ne le reçoit qu’une seule fois.
      */
      const textGroups =
        new Map();

      texts.forEach(
        (
          text,
          index
        ) => {
          const cacheKey =
            createTranslationCacheKey({
              text,
              sourceLanguage,
              targetLanguage,
              mimeType
            });

          const cachedResult =
            getValidCacheValue(
              translationCache,
              cacheKey,
              TRANSLATION_CACHE_TTL
            );

          if (cachedResult) {
            results[index] = {
              ...cachedResult,
              fromCache: true
            };

            return;
          }

          if (
            !textGroups.has(
              cacheKey
            )
          ) {
            textGroups.set(
              cacheKey,
              {
                text,
                cacheKey,
                indexes: []
              }
            );
          }

          textGroups
            .get(cacheKey)
            .indexes
            .push(index);
        }
      );

      const missingGroups =
        Array.from(
          textGroups.values()
        );

      const missingTexts =
        missingGroups.map(
          group => group.text
        );

      /*
      Une seule demande Google pour tous
      les textes qui ne sont pas en cache.
      */

      if (
        missingTexts.length > 0
      ) {
        const request = {
          parent: PARENT,

          contents:
            missingTexts,

          mimeType,

          targetLanguageCode:
            targetLanguage
        };

        if (sourceLanguage) {
          request.sourceLanguageCode =
            sourceLanguage;
        }

        const [response] =
          await translationClient
            .translateText(request);

        const googleTranslations =
          response.translations || [];

        if (
          googleTranslations.length !==
          missingTexts.length
        ) {
          throw new Error(
            "Google Cloud n’a pas retourné toutes les traductions demandées."
          );
        }

                googleTranslations.forEach(
          (
            translation,
            responseIndex
          ) => {
            const group =
              missingGroups[
                responseIndex
              ];

            if (!group) {
              return;
            }

            const {
              text: originalText,
              cacheKey,
              indexes
            } = group;

            const result = {
              originalText,

              translatedText:
                translation
                  .translatedText ||
                originalText,

              detectedLanguage:
                translation
                  .detectedLanguageCode ||
                sourceLanguage ||
                "",

              sourceLanguage:
                sourceLanguage ||
                translation
                  .detectedLanguageCode ||
                "",

              targetLanguage,

              fromCache:
                false,

              sharedRequest:
                indexes.length > 1,

              skipped:
                false
            };

            /*
            Réutiliser la même traduction pour toutes
            les occurrences identiques du lot.
            */
            indexes.forEach(index => {
              results[index] = {
                ...result
              };
            });

            saveTranslationCache(
              cacheKey,
              result
            );
          }
        );
      }

      /*
Compatibilité MaliPay Dashboard :

- translatedText fournit directement la traduction
  lorsque la requête ne contient qu’un seul texte ;

- translation conserve l’objet détaillé historique ;

- translations fournit une liste simple de textes traduits ;

- results conserve toutes les informations détaillées.

Ainsi, les anciennes et les nouvelles versions
du dashboard restent compatibles.
*/
const singleResult =
  results.length === 1
    ? results[0]
    : null;

const translatedTexts =
  results.map(result =>
    String(
      result?.translatedText || ""
    )
  );

return res.status(200).json({
  ok: true,

  count:
    results.length,

  /*
  Champ direct attendu par le dashboard.
  */
  translatedText:
    singleResult?.translatedText || "",

  /*
  Tableau simple utilisable pour les traductions groupées.
  */
  translatedTexts,

  /*
  Compatibilité avec le format pluriel.
  */
  translations:
    results,

  /*
  Résultats détaillés historiques.
  */
  results,

  /*
  Objet détaillé lorsqu’un seul texte est traduit.
  */
  translation:
    singleResult
});

    } catch (error) {
      console.error(
        "❌ Erreur Google Cloud Translation :",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "La traduction est momentanément indisponible.",

        details:
          NODE_ENV ===
          "development"
            ? error.message
            : undefined
      });
    }
  }
);

/*
=====================================================
TEST RÉEL GOOGLE CLOUD
=====================================================
*/

app.get(
  "/api/translation/test",
  async (req, res) => {
    try {
      const [response] =
        await translationClient
          .translateText({
            parent:
              PARENT,

            contents: [
              "Bienvenue sur MaliPay"
            ],

            mimeType:
              "text/plain",

            sourceLanguageCode:
              "fr",

            targetLanguageCode:
              "en"
          });

      const translation =
        response
          .translations?.[0];

      if (
        !translation ||
        typeof translation
          .translatedText !==
          "string"
      ) {
        throw new Error(
          "Google Cloud n’a retourné aucune traduction."
        );
      }

      return res.status(200).json({
        ok: true,

        provider:
          "Google Cloud Translation v3",

        originalText:
          "Bienvenue sur MaliPay",

        translatedText:
          translation.translatedText,

        sourceLanguage:
          "fr",

        targetLanguage:
          "en"
      });

    } catch (error) {
      console.error(
        "❌ Erreur du test Google Cloud :",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "Le test Google Cloud Translation a échoué.",

        details:
          NODE_ENV ===
          "development"
            ? error.message
            : undefined
      });
    }
  }
);

/*
=====================================================
ROUTES INCONNUES
=====================================================
*/

app.use((req, res) => {
  res.status(404).json({
    ok: false,

    error:
      "Route introuvable."
  });
});

/*
=====================================================
GESTION DES ERREURS EXPRESS
=====================================================
*/

app.use(
  (
    error,
    req,
    res,
    next
  ) => {
    console.error(
      "❌ Erreur interne du serveur de traduction :",
      error
    );

    if (res.headersSent) {
      return next(error);
    }

    if (
      error instanceof
      SyntaxError
    ) {
      return res.status(400).json({
        ok: false,

        error:
          "Le corps JSON de la requête est invalide."
      });
    }

    if (
      String(
        error.message || ""
      ).includes(
        "origine n’est pas autorisée"
      )
    ) {
      return res.status(403).json({
        ok: false,

        error:
          "Cette origine n’est pas autorisée."
      });
    }

    return res.status(500).json({
      ok: false,

      error:
        "Erreur interne du serveur de traduction."
    });
  }
);

/*
=====================================================
DÉMARRAGE DU SERVEUR
=====================================================
*/

const server =
  app.listen(
    PORT,
    () => {
      console.log(
        `✅ Serveur MaliPay Traduction démarré sur le port ${PORT}`
      );

      console.log(
        `✅ Projet Google Cloud : ${PROJECT_ID}`
      );

      console.log(
        `✅ Localisation Google Cloud : ${LOCATION}`
      );

      console.log(
        `✅ Environnement : ${NODE_ENV}`
      );
    }
  );

/*
=====================================================
ARRÊT PROPRE DU SERVEUR
=====================================================
*/

function shutdown(signal) {
  console.log(
    `\n⚠️ Signal ${signal} reçu. Arrêt du serveur...`
  );

    /*
  Arrêter proprement les tâches périodiques.
  */
  clearInterval(
    cacheCleanupInterval
  );

  pendingTranslationRequests.clear();

  server.close(() => {
    console.log(
      "✅ Serveur MaliPay Traduction arrêté proprement."
    );

    process.exit(0);
  });

  setTimeout(() => {
    process.exit(1);
  }, 10000).unref();
}

process.on(
  "SIGINT",
  () => shutdown("SIGINT")
);

process.on(
  "SIGTERM",
  () => shutdown("SIGTERM")
);
