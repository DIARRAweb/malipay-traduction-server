"use strict";

/*
=====================================================
MALIPAY — SERVEUR DE TRADUCTION
Google Cloud Translation Advanced v3
=====================================================
*/

require("dotenv").config();

const path = require("path");
const fs = require("fs");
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

/*
=====================================================
VALIDATION DES VARIABLES OBLIGATOIRES
=====================================================
*/

if (!PROJECT_ID) {
  console.error(
    "❌ GOOGLE_CLOUD_PROJECT_ID est absent du fichier .env."
  );

  process.exit(1);
}

/*
=====================================================
AUTHENTIFICATION GOOGLE CLOUD

Deux méthodes sont acceptées :

1. Développement local :
   GOOGLE_APPLICATION_CREDENTIALS
   pointe vers le fichier JSON local.

2. Production Render :
   GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON
   contient directement le JSON complet.
=====================================================
*/

function createTranslationClient() {
  const serviceAccountJson =
    String(
      process.env.GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON || ""
    ).trim();

  /*
  ===============================================
  MÉTHODE RENDER :
  JSON complet placé dans une variable secrète.
  ===============================================
  */

  if (serviceAccountJson) {
    let serviceAccount;

    try {
      serviceAccount =
        JSON.parse(serviceAccountJson);
    } catch (error) {
      console.error(
        "❌ GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON ne contient pas un JSON valide."
      );

      console.error(
        "Détail :",
        error.message
      );

      process.exit(1);
    }

    if (
      serviceAccount.type !== "service_account" ||
      !serviceAccount.client_email ||
      !serviceAccount.private_key
    ) {
      console.error(
        "❌ Le compte de service Google Cloud placé dans Render est incomplet."
      );

      process.exit(1);
    }

    if (
      serviceAccount.project_id &&
      serviceAccount.project_id !== PROJECT_ID
    ) {
      console.error(
        "❌ Le compte de service Render n’appartient pas au projet Google Cloud configuré."
      );

      process.exit(1);
    }

    console.log(
      `✅ Authentification Google chargée depuis la variable Render : ${serviceAccount.client_email}`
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
  MÉTHODE LOCALE :
  Fichier JSON indiqué dans le fichier .env.
  ===============================================
  */

  const configuredCredentialsPath =
    String(
      process.env.GOOGLE_APPLICATION_CREDENTIALS || ""
    ).trim();

  if (!configuredCredentialsPath) {
    console.error(
      "❌ Aucune authentification Google Cloud n’est configurée."
    );

    console.error(
      "Ajoute GOOGLE_APPLICATION_CREDENTIALS dans .env pour le test local."
    );

    console.error(
      "Ou ajoute GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON dans Render."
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
      "❌ Le fichier d’identification Google Cloud est introuvable."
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
      "❌ Le fichier JSON Google Cloud local est illisible ou invalide."
    );

    console.error(
      "Détail :",
      error.message
    );

    process.exit(1);
  }

  if (
    localServiceAccount.type !== "service_account" ||
    !localServiceAccount.client_email ||
    !localServiceAccount.private_key
  ) {
    console.error(
      "❌ Le fichier de compte de service Google Cloud local est incomplet."
    );

    process.exit(1);
  }

  if (
    localServiceAccount.project_id &&
    localServiceAccount.project_id !== PROJECT_ID
  ) {
    console.error(
      "❌ Le fichier de compte de service local n’appartient pas au projet configuré."
    );

    process.exit(1);
  }

  /*
  Google utilise automatiquement le chemin absolu
  configuré dans cette variable.
  */

  process.env.GOOGLE_APPLICATION_CREDENTIALS =
    absoluteCredentialsPath;

  console.log(
    `✅ Authentification Google chargée depuis le fichier local : ${localServiceAccount.client_email}`
  );

  return new TranslationServiceClient({
    projectId: PROJECT_ID
  });
}

const translationClient =
  createTranslationClient();

/*
=====================================================
MIDDLEWARES EXPRESS
=====================================================
*/

app.disable("x-powered-by");

app.use(
  cors({
    origin: true,

    methods: [
      "GET",
      "POST",
      "OPTIONS"
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization"
    ]
  })
);

app.use(
  express.json({
    limit: "100kb"
  })
);

/*
=====================================================
PAGE D’ACCUEIL DU SERVEUR
=====================================================
*/

app.get("/", (req, res) => {
  res.status(200).json({
    ok: true,

    service:
      "MaliPay Translation Server",

    message:
      "Le serveur de traduction fonctionne correctement.",

    googleCloudConfigured: true,

    projectId:
      PROJECT_ID,

    location:
      LOCATION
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

      projectId:
        PROJECT_ID,

      location:
        LOCATION,

      timestamp:
        new Date().toISOString()
    });
  }
);

/*
=====================================================
TEST RÉEL GOOGLE CLOUD TRANSLATION

Cette route traduit :
"Bienvenue sur MaliPay"
du français vers l’anglais.
=====================================================
*/

app.get(
  "/api/translation/test",
  async (req, res) => {
    try {
      const parent =
        `projects/${PROJECT_ID}/locations/${LOCATION}`;

      const [response] =
        await translationClient.translateText({
          parent,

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
        response.translations?.[0];

      if (
        !translation ||
        typeof translation.translatedText !==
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
        "❌ Erreur Google Cloud Translation :",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "La connexion à Google Cloud Translation a échoué.",

        details:
          error.message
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
  (error, req, res, next) => {
    console.error(
      "❌ Erreur interne du serveur de traduction :",
      error
    );

    if (res.headersSent) {
      return next(error);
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

const server = app.listen(
  PORT,
  () => {
    console.log(
      `✅ Serveur MaliPay Traduction démarré sur le port ${PORT}`
    );

    console.log(
      `✅ Projet Google Cloud configuré : ${PROJECT_ID}`
    );

    console.log(
      `✅ Localisation Google Cloud : ${LOCATION}`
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