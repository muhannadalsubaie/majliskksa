// نقطة دخول حزمة الطاولة بدون نت (للتطبيقين): تحط MajliskLocal في globalThis
import { MajliskLocal } from './room';
(globalThis as unknown as { MajliskLocal: typeof MajliskLocal }).MajliskLocal = MajliskLocal;
