import type { TableRoom } from './table-room';
import type { UserHub } from './user-hub';
import type { VoiceRoom } from './voice-room';
import type { Presence } from './presence';
import type { BowlingRoom } from './bowling-room';
import type { TourRoom } from './tour-room';

export interface Env {
  FIREBASE_PROJECT_ID: string;
  FIREBASE_SERVICE_ACCOUNT: string;
  /** اختياري: حساب خدمة Play Console للتحقق من مشتريات أندرويد (وإلا حساب Firebase) */
  PLAY_SERVICE_ACCOUNT?: string;
  /** بصمات SHA-256 (مفصولة بفواصل) لإيميلات المطوّرين أصحاب العملات اللا محدودة */
  UNLIMITED_EMAIL_SHA256?: string;
  TABLES: DurableObjectNamespace<TableRoom>;
  HUBS: DurableObjectNamespace<UserHub>;
  /** غرفة المحادثة الصوتية لكل طاولة (مستقلة عن غرفة اللعب) */
  VOICES: DurableObjectNamespace<VoiceRoom>;
  /** المتصلون في التطبيق كله (غرفة وحدة): العدد يتحدث على طول، والقائمة عند الطلب */
  PRESENCE: DurableObjectNamespace<Presence>;
  /** غرف البولينج أونلاين: موجودة في الخادم التجريبي بس */
  BOWLING?: DurableObjectNamespace<BowlingRoom>;
  /** البطولات: موجودة في الخادم التجريبي بس */
  TOURS?: DurableObjectNamespace<TourRoom>;
  /** للتطوير المحلي فقط (ملف .dev.vars): يسمح بتوكنات وهمية ويتجاوز العملات. لا يُضبط في الإنتاج أبداً. */
  DEV_AUTH?: string;
  /** "1" = نقبل مكافأة الإعلانات التجريبية بلا SSV (أثناء التطوير بإعلانات Google التجريبية فقط) */
  ADS_TEST_REWARDS?: string;
  /** "1" = الشراء التجريبي (TestFlight) يُقبل — وقت مراجعة أبل بس */
  ALLOW_SANDBOX_PURCHASES?: string;
  /** الألعاب التجريبية (طرنيب، تريكس، كنكان، شايب): أسماء المستخدمين اللي تطلع لهم، مفصولة بفاصلة */
  BETA_GAME_USERS?: string;
  /** Cloudflare Realtime (المحادثة الصوتية): معرّف التطبيق (ليس سرياً) ومفتاحه (سر) */
  REALTIME_APP_ID?: string;
  REALTIME_APP_SECRET?: string;
  /** شراء العملات في الآيفون: مفتاح In-App Purchase من App Store Connect (أسرار) */
  APPSTORE_IAP_KEY?: string;
  APPSTORE_IAP_KEY_ID?: string;
  APPSTORE_IAP_ISSUER_ID?: string;
  /** "1" = هذا الخادم التجريبي السري (staging.ts) */
  STAGING?: string;
  /** أسماء المستخدمين المسموح لهم بالخادم التجريبي (مفصولة بفاصلة): في الأساسي يطلع لهم زر التحويل، وفي التجريبي بس هم يدخلون */
  STAGING_USERS?: string;
  /** "1" = الأشياء الجديدة (ألعاب جديدة وبطولات) مخفية عن النسخة القديمة من التطبيق لين ينزل التحديث للناس */
  HIDE_NEW?: string;
}
