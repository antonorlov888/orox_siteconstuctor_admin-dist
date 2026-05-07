"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.I18nContext = exports.useI18n = void 0;
exports.App = App;
const React = __importStar(require("react"));
const Navigation_1 = require("./blocks/Navigation");
const Hero_1 = require("./blocks/Hero");
const TextImage_1 = require("./blocks/TextImage");
const Documents_1 = require("./blocks/Documents");
const Footer_1 = require("./blocks/Footer");
const Activity_1 = require("./blocks/Activity");
const News_1 = require("./blocks/News");
const Contacts_1 = require("./blocks/Contacts");
const Accordion_1 = require("./blocks/Accordion");
const Table_1 = require("./blocks/Table");
const Divider_1 = require("./blocks/Divider");
const Stats_1 = require("./blocks/Stats");
const Team_1 = require("./blocks/Team");
const Gallery_1 = require("./blocks/Gallery");
const Logos_1 = require("./blocks/Logos");
const Cta_1 = require("./blocks/Cta");
const Schedule_1 = require("./blocks/Schedule");
const Embed_1 = require("./blocks/Embed");
const i18n_1 = require("./i18n");
// Re-export for blocks / callers that previously imported the hook from here.
// The canonical source is `./i18n` — keep this export for back-compat.
var i18n_2 = require("./i18n");
Object.defineProperty(exports, "useI18n", { enumerable: true, get: function () { return i18n_2.useI18n; } });
Object.defineProperty(exports, "I18nContext", { enumerable: true, get: function () { return i18n_2.I18nContext; } });
function renderBlock(block, slug, assetUrl) {
    switch (block.type) {
        case 'navigation': return React.createElement(Navigation_1.Navigation, { key: block.id, block: block, assetUrl: assetUrl, slug: slug });
        case 'hero': return React.createElement(Hero_1.Hero, { key: block.id, block: block, assetUrl: assetUrl });
        case 'text_image': return React.createElement(TextImage_1.TextImage, { key: block.id, block: block, assetUrl: assetUrl });
        case 'documents': return React.createElement(Documents_1.Documents, { key: block.id, block: block, slug: slug });
        case 'footer': return React.createElement(Footer_1.Footer, { key: block.id, block: block });
        case 'activity': return React.createElement(Activity_1.Activity, { key: block.id, block: block, assetUrl: assetUrl });
        case 'news': return React.createElement(News_1.News, { key: block.id, block: block });
        case 'contacts': return React.createElement(Contacts_1.Contacts, { key: block.id, block: block });
        case 'accordion': return React.createElement(Accordion_1.Accordion, { key: block.id, block: block });
        case 'table': return React.createElement(Table_1.Table, { key: block.id, block: block });
        case 'divider': return React.createElement(Divider_1.Divider, { key: block.id, block: block });
        // Stage 3c — additive block types. Unknown `type` values (e.g. a future
        // schema revision rolled out before a host updates) fall through to null
        // per §12.3: "unknown types are skipped in the renderer for now."
        case 'stats': return React.createElement(Stats_1.Stats, { key: block.id, block: block });
        case 'team': return React.createElement(Team_1.Team, { key: block.id, block: block, assetUrl: assetUrl });
        case 'gallery': return React.createElement(Gallery_1.Gallery, { key: block.id, block: block, assetUrl: assetUrl });
        case 'logos': return React.createElement(Logos_1.Logos, { key: block.id, block: block, assetUrl: assetUrl });
        case 'cta': return React.createElement(Cta_1.Cta, { key: block.id, block: block });
        case 'schedule': return React.createElement(Schedule_1.Schedule, { key: block.id, block: block });
        case 'embed': return React.createElement(Embed_1.Embed, { key: block.id, block: block });
        default:
            // Unknown block type — skip. See stage-3c back-compat note above.
            return null;
    }
}
function App({ config, assetUrl, lang }) {
    const { languages, defaultLanguage } = (0, i18n_1.resolveLanguages)(config);
    const activeLang = lang && languages.includes(lang) ? lang : defaultLanguage;
    const blocks = [...config.blocks]
        .filter((b) => b.visible !== false)
        .sort((a, b) => a.order - b.order);
    const ctx = {
        lang: activeLang,
        fallback: defaultLanguage,
        languages,
    };
    return (React.createElement(i18n_1.I18nContext.Provider, { value: ctx },
        React.createElement("a", { id: "top" }),
        blocks.map((b) => renderBlock(b, config.slug, assetUrl))));
}
//# sourceMappingURL=App.js.map