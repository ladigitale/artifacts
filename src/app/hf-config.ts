/**
 * Configuration de `sonic-hugging-face-infer` pour le viewer.
 *
 * Sans `configureHuggingFace()` le composant reste inactif. Son attribut `model` est une clé
 * de la liste de modèles configurée. Le viewer la construit à partir de deux sources :
 *
 *  1. des raccourcis curés (`HF_SHORTCUTS`) : alias courts, révision et options figées ;
 *  2. tout identifiant `org/nom` (ou URL `https://huggingface.co/org/nom`) rencontré dans le
 *     document : résolu via l'API du Hub AVANT le rendu (tâche = `pipeline_tag`, révision =
 *     sha courant, dtype = variante ONNX la plus légère, taille = poids réel des fichiers).
 *
 * Garde-fous maintenus pour les identifiants libres : modèle public, non « gated », avec des
 * poids ONNX (Transformers.js), tâche supportée par le composant (pas de génération libre de
 * texte), taille bornée, consentement avant tout téléchargement lourd. Les modèles sont
 * toujours téléchargés depuis le Hub dans le navigateur de l'utilisateur ; rien n'est copié
 * dans ce dépôt.
 *
 * Appelé à la demande par `addons.ts` : rien n'est chargé pour les artefacts sans le composant.
 */
import {
  configureHuggingFace,
  defineHuggingFaceModels,
} from "@supersoniks/creative-stack/hugging-face-infer";

/** Moteur : Transformers.js, version exacte (jamais un tag), servi par jsDelivr (CSP : script-src/worker-src). */
const TRANSFORMERS_VERSION = "4.3.0";
/** onnxruntime-web attendu par Transformers.js 4.3.0 (voir sa package.json). */
const ORT_VERSION = "1.31.0-dev.20260914-8d85527a0";

const HUB = "https://huggingface.co";
const ID_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
/** Au-delà, un modèle d'artefact est refusé (poids des fichiers ONNX retenus). */
const MAX_MODEL_MB = 600;

/**
 * Raccourcis SAM 2.1. Par défaut sur le processeur (WASM, 8 bits) : l'encodeur fp16 sur WebGPU a produit un masque faux
 * sans aucune erreur (Chrome Android), et rien ne garantit les autres GPU. Les variantes `-gpu` (expérimentales)
 * essaient WebGPU d'abord, WASM en secours en cas de panne détectée.
 */
const SAM_BASE = {
  "sam2-tiny": {
    task: "image-segmentation",
    engine: "sam",
    devices: ["wasm"],
    repo: "onnx-community/sam2.1-hiera-tiny-ONNX",
    revision: "814a066640debee5a91e70aa401fb8e17e030503",
    options: {
      dtype: {vision_encoder: "fp16", prompt_encoder_mask_decoder: "fp32"},
      dtypeByDevice: {
        webgpu: {vision_encoder: "fp16", prompt_encoder_mask_decoder: "fp32"},
        wasm: {vision_encoder: "q8", prompt_encoder_mask_decoder: "q8"},
      },
    },
    sizeBytes: 61_200_000,
    license: "apache-2.0",
    label: "Détourage d'objet (SAM 2)",
    description: "Détoure l'objet que tu désignes dans l'image, localement dans ton navigateur.",
  },
  /** SAM 2.1 small : contours plus fins que tiny. GPU (encodeur fp16, décodeur fp32) 103 Mo, processeur 8 bits 69 Mo. */
  "sam2-small": {
    task: "image-segmentation",
    engine: "sam",
    devices: ["wasm"],
    repo: "onnx-community/sam2.1-hiera-small-ONNX",
    revision: "a7df49d8de14b9d2e4504d1687b0d568f905fd8d",
    options: {
      dtype: {vision_encoder: "fp16", prompt_encoder_mask_decoder: "fp32"},
      dtypeByDevice: {
        webgpu: {vision_encoder: "fp16", prompt_encoder_mask_decoder: "fp32"},
        wasm: {vision_encoder: "q8", prompt_encoder_mask_decoder: "q8"},
      },
    },
    sizeBytes: 68_400_000,
    license: "apache-2.0",
    label: "Détourage d'objet (SAM 2, précis)",
    description: "Détoure l'objet que tu désignes, avec des contours plus fins, localement dans ton navigateur.",
  },
  /** SAM 2.1 base-plus : le plus précis des trois. GPU (encodeur fp16, décodeur fp32) 175 Mo, processeur 8 bits 109 Mo. */
  "sam2-base-plus": {
    task: "image-segmentation",
    engine: "sam",
    devices: ["wasm"],
    repo: "onnx-community/sam2.1-hiera-base-plus-ONNX",
    revision: "bab18593f44e652f04cf18b60b3690f60e8996b0",
    options: {
      dtype: {vision_encoder: "fp16", prompt_encoder_mask_decoder: "fp32"},
      dtypeByDevice: {
        webgpu: {vision_encoder: "fp16", prompt_encoder_mask_decoder: "fp32"},
        wasm: {vision_encoder: "q8", prompt_encoder_mask_decoder: "q8"},
      },
    },
    sizeBytes: 107_600_000,
    license: "apache-2.0",
    label: "Détourage d'objet (SAM 2, très précis)",
    description: "Détoure l'objet que tu désignes, avec les contours les plus fins, localement dans ton navigateur.",
  },
} as const;

/** Raccourcis : alias court → modèle figé (révision épinglée). Facultatifs, `org/nom` marche aussi. */
export const HF_SHORTCUTS = defineHuggingFaceModels({
  /**
   * Segment Anything 2.1 (tiny) pour `sonic-segment-anything`. GPU : encodeur fp16 (67 Mo) + décodeur fp32 (21 Mo ; en fp16 il
   * débordait sur des GPU mobiles et produisait un masque bruité ; le q4f16 dégradait les contours). Sans GPU, ou si le GPU lâche en cours de calcul : 8 bits (61 Mo), fait pour le processeur.
   */
  ...SAM_BASE,
  "depth-small": {
    task: "depth-estimation",
    repo: "Xenova/depth-anything-small-hf",
    revision: "2e942621ab9f2371c1df9eb223291b5ac31475e6",
    options: {dtype: "q8"},
    sizeBytes: 27_000_000,
    label: "Profondeur d'image",
    description: "Estime la profondeur d'une photo, localement dans ton navigateur.",
  },
  "zero-shot": {
    task: "zero-shot-classification",
    repo: "Xenova/mobilebert-uncased-mnli",
    revision: "8b0ea66ab7b190bba77418ba03b67d69cfc9a1ee",
    options: {dtype: "q8"},
    sizeBytes: 25_000_000,
    label: "Classement de texte",
    description: "Classe un texte (anglais) parmi les étiquettes proposées, localement.",
  },
  /**
   * Même voix que `voix`, en demi-précision : deux fois moins à télécharger, et calculée par la puce graphique.
   * Sans elle (ou si elle rend du bruit), `sonic-modular voice="voix-legere voix"` passe à la version processeur.
   */
  "voix-legere": {
    task: "text-to-speech",
    devices: ["webgpu"],
    repo: "Kanha-AI/supertonic-tts-2-fp16-ONNX",
    revision: "5848bad597d9faf407998f5850d848fa0301744f",
    options: {dtype: "fp16"},
    sizeBytes: 126_000_000,
    license: "openrail",
    label: "Voix générée (légère)",
    description: "Dit et chante un texte avec une voix naturelle, localement dans ton navigateur.",
  },
  /**
   * Voix générée à partir d'un texte (`sonic-modular voice="voix"`) : Supertonic 2, dix voix, français et anglais compris.
   * Sur le processeur, comme SAM : même résultat partout. Poids en 32 bits seulement, donc gros : toujours sur accord.
   */
  voix: {
    task: "text-to-speech",
    devices: ["wasm"],
    repo: "onnx-community/Supertonic-TTS-2-ONNX",
    revision: "68d4d9420d0e0e51d14656e1ec5c9b091490b49e",
    options: {dtype: "fp32"},
    sizeBytes: 262_000_000,
    license: "openrail",
    label: "Voix générée",
    description: "Dit et chante un texte avec une voix naturelle, localement dans ton navigateur.",
  },
  /** Variantes « carte graphique » des modèles SAM (expérimentales, voir SAM_BASE). */
  "sam2-tiny-gpu": samGpu("sam2-tiny", 88_500_000),
  "sam2-small-gpu": samGpu("sam2-small", 102_800_000),
  "sam2-base-plus-gpu": samGpu("sam2-base-plus", 174_600_000),
  // anciens noms (processeur), identiques aux raccourcis de base
  "sam2-tiny-cpu": SAM_BASE["sam2-tiny"],
  "sam2-small-cpu": SAM_BASE["sam2-small"],
  "sam2-base-plus-cpu": SAM_BASE["sam2-base-plus"],
});

/** Variante GPU (expérimentale) d'un raccourci SAM : WebGPU d'abord (encodeur fp16, décodeur fp32), WASM en secours. */
function samGpu(alias: "sam2-tiny" | "sam2-small" | "sam2-base-plus", sizeBytes: number) {
  const base = SAM_BASE[alias];
  return {...base, devices: ["webgpu", "wasm"] as const, sizeBytes, label: `${base.label} — carte graphique`};
}

/**
 * `pipeline_tag` du Hub → tâche du composant. Les tâches absentes (text-generation,
 * text-to-image…) ne sont pas supportées : pas de génération libre dans un artefact.
 */
const TASK_BY_PIPELINE: Record<string, string> = {
  "feature-extraction": "feature-extraction",
  "sentence-similarity": "feature-extraction",
  "text-classification": "text-classification",
  "zero-shot-classification": "zero-shot-classification",
  translation: "translation",
  "token-classification": "token-classification",
  "fill-mask": "fill-mask",
  "question-answering": "question-answering",
  "image-classification": "image-classification",
  "zero-shot-image-classification": "zero-shot-image-classification",
  "object-detection": "object-detection",
  "zero-shot-object-detection": "zero-shot-object-detection",
  "image-feature-extraction": "image-feature-extraction",
  "image-segmentation": "image-segmentation",
  "depth-estimation": "depth-estimation",
  "image-to-text": "image-to-text",
  "audio-classification": "audio-classification",
  "automatic-speech-recognition": "automatic-speech-recognition",
};

/** Variantes ONNX par ordre de préférence (la plus légère d'abord, adaptée au CPU). */
const DTYPES: readonly [dtype: string, suffix: string][] = [
  ["q8", "_quantized"],
  ["int8", "_int8"],
  ["uint8", "_uint8"],
  ["q4", "_q4"],
  ["fp16", "_fp16"],
  ["fp32", ""],
];
const KNOWN_SUFFIX = /_(quantized|int8|uint8|q4f16|q4|bnb4|fp16)$/;

type HubFile = {rfilename: string; size?: number};
type HubInfo = {
  sha?: string;
  pipeline_tag?: string;
  private?: boolean;
  gated?: boolean | string;
  disabled?: boolean;
  siblings?: HubFile[];
  cardData?: {license?: string};
};

type ModelDef = {
  task: string;
  repo: string;
  revision: string;
  options?: Record<string, unknown>;
  devices?: readonly ("webgpu" | "wasm")[];
  sizeBytes?: number;
  license?: string;
  label?: string;
  description?: string;
};

/** `org/nom` ou URL du Hub → `org/nom` (null si le format n'est pas reconnu). */
export function hubIdOf(value: string): string | null {
  const v = value.trim();
  if (ID_RE.test(v)) return v;
  const m = /^https:\/\/(?:www\.)?huggingface\.co\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/?$/i.exec(v);
  return m ? m[1] : null;
}

/** Définition d'un modèle du Hub, ou la raison du refus. */
async function resolveFromHub(id: string): Promise<{def: ModelDef} | {error: string}> {
  let info: HubInfo;
  try {
    const res = await fetch(`${HUB}/api/models/${id}?blobs=true`);
    if (!res.ok) return {error: res.status === 404 ? "introuvable ou privé" : `Hub HTTP ${res.status}`};
    info = (await res.json()) as HubInfo;
  } catch (e) {
    return {error: `Hub injoignable (${e instanceof Error ? e.message : String(e)})`};
  }
  if (info.private || info.disabled) return {error: "modèle privé ou désactivé"};
  if (info.gated) return {error: "modèle « gated » (accès sur demande) : non supporté"};
  if (!info.sha) return {error: "révision introuvable"};
  const task = TASK_BY_PIPELINE[info.pipeline_tag ?? ""];
  if (!task) {
    return {
      error: `tâche « ${info.pipeline_tag ?? "inconnue"} » non supportée (tâches : ${[...new Set(Object.values(TASK_BY_PIPELINE))].join(", ")})`,
    };
  }
  const onnx = (info.siblings ?? []).filter((f) => /^onnx\/.+\.onnx$/.test(f.rfilename));
  if (!onnx.length) return {error: "pas de poids ONNX (format requis par Transformers.js)"};

  for (const [dtype, suffix] of DTYPES) {
    const files = onnx.filter((f) => {
      const stem = f.rfilename.replace(/^onnx\//, "").replace(/\.onnx$/, "");
      return suffix ? stem.endsWith(suffix) : !KNOWN_SUFFIX.test(stem);
    });
    if (!files.length) continue;
    // Reconnaissance vocale (Whisper) : Transformers.js ne télécharge que l'encodeur et le décodeur fusionné.
    const used = task === "automatic-speech-recognition" ? files.filter((f) => /^onnx\/(encoder_model|decoder_model_merged)(_[a-z0-9]+)?\.onnx$/.test(f.rfilename)) : files;
    const stems = new Set((used.length ? used : files).map((f) => f.rfilename));
    // Poids externes (`.onnx_data`) des fichiers retenus.
    const sizeBytes = (info.siblings ?? [])
      .filter((f) => stems.has(f.rfilename) || [...stems].some((s) => f.rfilename.startsWith(`${s}_data`)))
      .reduce((sum, f) => sum + (f.size ?? 0), 0);
    if (sizeBytes > MAX_MODEL_MB * 1_000_000) {
      return {error: `${Math.round(sizeBytes / 1e6)} Mo > ${MAX_MODEL_MB} Mo`};
    }
    return {
      def: {
        task,
        repo: id,
        revision: info.sha,
        options: {dtype},
        sizeBytes: sizeBytes || undefined,
        license: info.cardData?.license,
        label: id,
      },
    };
  }
  return {error: "aucune variante ONNX exploitable"};
}

/* ------------------------------------------------------------------ */
/* Document → modèles                                                  */
/* ------------------------------------------------------------------ */

/**
 * Alias résolus en direct sur le Hub (révision = sha courant, figée pour la page) : pas de révision
 * épinglée ici, le modèle suit son dépôt officiel. `whisper-tiny` est le modèle par défaut de
 * `sonic-listen engine="whisper"` (reconnaissance vocale sur l'appareil).
 */
const HUB_ALIASES: Record<string, string> = {
  "whisper-tiny": "onnx-community/whisper-tiny",
  "whisper-base": "onnx-community/whisper-base",
  "whisper-small": "onnx-community/whisper-small",
};

function collectModels(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 64 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const v of value) collectModels(v, out, depth + 1);
    return;
  }
  const node = value as Record<string, unknown>;
  // sonic-segment-anything n'utilise que les raccourcis `engine: "sam"` (pas de résolution libre sur le Hub).
  if (typeof node.tagName === "string" && node.tagName.toLowerCase() === "sonic-hugging-face-infer") {
    const model = (node.attributes as Record<string, unknown> | undefined)?.model;
    if (typeof model === "string") out.add(model);
  }
  // sonic-listen engine="whisper" | "auto" : reconnaissance vocale locale (modèle par défaut whisper-tiny).
  if (typeof node.tagName === "string" && node.tagName.toLowerCase() === "sonic-listen") {
    const attrs = (node.attributes as Record<string, unknown> | undefined) ?? {};
    const engine = typeof attrs.engine === "string" ? attrs.engine : "native";
    // moteur écrit en dur, ou choisi en direct par une liaison (`::engine`) : le modèle doit être prêt dans les deux cas
    if (engine === "whisper" || engine === "auto" || "::engine" in attrs) out.add(typeof attrs.model === "string" && attrs.model ? attrs.model : "whisper-tiny");
  }
  for (const v of Object.values(node)) collectModels(v, out, depth + 1);
}

const resolved = new Map<string, ModelDef | null>();
let applied = new Set<string>();
let started = false;

/**
 * Configure l'inférence pour ce document : raccourcis + modèles `org/nom` qu'il utilise.
 * À attendre AVANT le rendu (reconfigurer redémarre les composants déjà connectés).
 */
export async function configureViewerHuggingFace(doc: unknown): Promise<void> {
  const wanted = new Set<string>();
  collectModels(doc, wanted);

  await Promise.all(
    [...wanted].map(async (value) => {
      if (Object.prototype.hasOwnProperty.call(HF_SHORTCUTS, value) || resolved.has(value)) return;
      const id = HUB_ALIASES[value] ?? hubIdOf(value);
      if (!id) {
        console.warn(`[artifacts] modèle HF « ${value} » : utiliser org/nom, l'URL du modèle ou un raccourci (${Object.keys(HF_SHORTCUTS).join(", ")}).`);
        resolved.set(value, null);
        return;
      }
      const r = await resolveFromHub(id);
      if ("error" in r) console.warn(`[artifacts] modèle HF « ${id} » refusé : ${r.error}.`);
      const def = "def" in r ? r.def : null;
      // Whisper (dictée de sonic-listen) : sur le processeur, comme SAM. Sur Chrome Android, WebGPU est pris
      // d'abord et le modèle 8 bits y échoue ; la version processeur a été vérifiée de bout en bout.
      if (def && HUB_ALIASES[value]) {
        def.devices = ["wasm"];
        def.label = "Dictée sur l'appareil (Whisper)";
        def.description = "Transcrit ta voix localement dans ton navigateur : rien n'est envoyé.";
      }
      resolved.set(value, def);
    }),
  );

  const models: Record<string, ModelDef> = {...HF_SHORTCUTS};
  const keys = new Set<string>();
  for (const [value, def] of resolved) {
    if (def) {
      models[value] = def;
      keys.add(value);
    }
  }
  const same = started && keys.size === applied.size && [...keys].every((k) => applied.has(k));
  if (same) return;
  started = true;
  applied = keys;

  configureHuggingFace({
    runtime: {
      source: "cdn",
      version: TRANSFORMERS_VERSION,
      url: `https://cdn.jsdelivr.net/npm/@huggingface/transformers@${TRANSFORMERS_VERSION}/dist/transformers.min.js`,
      // Les binaires ONNX Runtime ne sont pas dans le paquet transformers : onnxruntime-web
      // à la version exacte qu'il déclare.
      wasmPaths: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`,
    },
    models,
    defaults: {load: "consent", consentAboveMB: 20, allowWasmUpToMB: MAX_MODEL_MB},
  });
}
