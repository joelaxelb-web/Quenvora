import React, { useMemo } from 'react';
import { Flame, Monitor, Moon, Snowflake, Sparkles } from 'lucide-react';
import { HOLIDAY_THEMES, type HolidayThemeId } from '../utils/festiveTheme';

interface AmbientParticle {
  id: number;
  leftPct: number;
  sizePx: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
  opacity: number;
  isStar?: boolean;
}

const AMBIENT_PARTICLES: AmbientParticle[] = Array.from({ length: 24 }, (_, idx) => {
  const seed = (idx * 37 + 13) % 100;
  return {
    id: idx,
    leftPct: ((idx * 4.3 + (seed % 7)) % 97) + 1.5,
    sizePx: 4 + (idx % 4) * 2.2,
    durationSec: 11 + (idx % 6) * 2.3,
    delaySec: -((idx * 1.7) % 14),
    driftPx: (idx % 2 === 0 ? 1 : -1) * (14 + (idx % 5) * 6),
    opacity: 0.28 + (idx % 5) * 0.11,
    isStar: idx % 3 === 0,
  };
});

export const FestiveAmbientBackdrop: React.FC<{
  theme: HolidayThemeId;
  ambientEnabled: boolean;
}> = React.memo(({ theme, ambientEnabled }) => {
  if (theme === 'default') return null;

  return (
    <>
      {/* Atmospheric seasonal ambient radial wash behind content */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-500"
        style={
          theme === 'natal'
            ? {
                background:
                  'radial-gradient(52% 42% at 8% 12%, rgba(22, 101, 52, 0.22) 0%, transparent 72%), radial-gradient(48% 38% at 92% 16%, rgba(185, 28, 28, 0.18) 0%, transparent 72%), radial-gradient(60% 45% at 50% 100%, rgba(251, 191, 36, 0.07) 0%, transparent 75%)',
              }
            : theme === 'tahun_baru'
            ? {
                background:
                  'radial-gradient(50% 40% at 15% 10%, rgba(245, 158, 11, 0.16) 0%, transparent 70%), radial-gradient(50% 45% at 88% 18%, rgba(56, 189, 248, 0.16) 0%, transparent 72%)',
              }
            : theme === 'imlek'
            ? {
                background:
                  'radial-gradient(54% 44% at 12% 10%, rgba(220, 38, 38, 0.22) 0%, transparent 72%), radial-gradient(48% 40% at 88% 18%, rgba(250, 204, 21, 0.14) 0%, transparent 70%)',
              }
            : {
                background:
                  'radial-gradient(55% 44% at 12% 10%, rgba(16, 185, 129, 0.20) 0%, transparent 72%), radial-gradient(46% 38% at 88% 16%, rgba(234, 179, 8, 0.14) 0%, transparent 70%)',
              }
        }
      />

      {/* GPU-accelerated falling snow / festive sparkles overlay */}
      {ambientEnabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-20 overflow-hidden"
        >
          {AMBIENT_PARTICLES.map((p) => {
            if (theme === 'natal') {
              return (
                <span
                  key={p.id}
                  className="qv-snow-particle"
                  style={
                    {
                      left: `${p.leftPct}%`,
                      width: `${p.sizePx}px`,
                      height: `${p.sizePx}px`,
                      opacity: p.opacity,
                      '--qv-fall-dur': `${p.durationSec}s`,
                      '--qv-fall-delay': `${p.delaySec}s`,
                      '--qv-fall-drift': `${p.driftPx}px`,
                    } as React.CSSProperties
                  }
                >
                  {p.isStar ? (
                    <svg viewBox="0 0 24 24" className="h-full w-full text-sky-100/90" fill="none">
                      <path
                        d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                      />
                    </svg>
                  ) : (
                    <span className="block h-full w-full rounded-full bg-white shadow-[0_0_6px_rgba(224,242,254,0.85)]" />
                  )}
                </span>
              );
            }

            if (theme === 'tahun_baru') {
              return (
                <span
                  key={p.id}
                  className="qv-sparkle-particle"
                  style={
                    {
                      left: `${p.leftPct}%`,
                      width: `${p.sizePx + 2}px`,
                      height: `${p.sizePx + 2}px`,
                      opacity: p.opacity * 0.9,
                      '--qv-fall-dur': `${p.durationSec * 0.95}s`,
                      '--qv-fall-delay': `${p.delaySec}s`,
                      '--qv-fall-drift': `${p.driftPx * 0.7}px`,
                    } as React.CSSProperties
                  }
                >
                  <svg
                    viewBox="0 0 24 24"
                    className={`h-full w-full ${p.id % 2 === 0 ? 'text-amber-300' : 'text-sky-300'}`}
                    fill="currentColor"
                  >
                    <path d="M12 2l2.1 6.4L20.5 10l-6.4 1.6L12 18l-2.1-6.4L3.5 10l6.4-1.6L12 2z" />
                  </svg>
                </span>
              );
            }

            if (theme === 'imlek') {
              return (
                <span
                  key={p.id}
                  className="qv-sparkle-particle"
                  style={
                    {
                      left: `${p.leftPct}%`,
                      width: `${Math.max(4, p.sizePx - 1)}px`,
                      height: `${Math.max(4, p.sizePx - 1)}px`,
                      opacity: p.opacity * 0.85,
                      '--qv-fall-dur': `${p.durationSec}s`,
                      '--qv-fall-delay': `${p.delaySec}s`,
                      '--qv-fall-drift': `${p.driftPx * 0.6}px`,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className={`block h-full w-full rounded-full ${
                      p.id % 2 === 0
                        ? 'bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.75)]'
                        : 'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.7)]'
                    }`}
                  />
                </span>
              );
            }

            // Idul Fitri golden/emerald starlight
            return (
              <span
                key={p.id}
                className="qv-sparkle-particle"
                style={
                  {
                    left: `${p.leftPct}%`,
                    width: `${p.sizePx + 1}px`,
                    height: `${p.sizePx + 1}px`,
                    opacity: p.opacity * 0.85,
                    '--qv-fall-dur': `${p.durationSec * 1.05}s`,
                    '--qv-fall-delay': `${p.delaySec}s`,
                    '--qv-fall-drift': `${p.driftPx * 0.65}px`,
                  } as React.CSSProperties
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  className={`h-full w-full ${p.id % 2 === 0 ? 'text-amber-300' : 'text-emerald-300'}`}
                  fill="currentColor"
                >
                  <path d="M12 2l2.2 6.8h7.1l-5.7 4.2 2.2 6.8L12 15.6l-5.8 4.2 2.2-6.8-5.7-4.2h7.1L12 2z" />
                </svg>
              </span>
            );
          })}
        </div>
      )}
    </>
  );
});
FestiveAmbientBackdrop.displayName = 'FestiveAmbientBackdrop';

export const FestiveHeroDecor: React.FC<{ theme: HolidayThemeId }> = React.memo(({ theme }) => {
  if (theme === 'default') return null;

  if (theme === 'natal') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Top pine garland with hanging Christmas baubles, holly berries & warm fairy lights */}
        <svg
          viewBox="0 0 1440 84"
          preserveAspectRatio="none"
          className="absolute inset-x-0 top-0 h-14 sm:h-[76px] w-full"
        >
          <defs>
            <linearGradient id="qvGarlandPine" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#064E3B" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#047857" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#064E3B" stopOpacity="0.92" />
            </linearGradient>
            <radialGradient id="qvBaubleRed" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#FCA5A5" />
              <stop offset="45%" stopColor="#DC2626" />
              <stop offset="100%" stopColor="#7F1D1D" />
            </radialGradient>
            <radialGradient id="qvBaubleGold" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#92400E" />
            </radialGradient>
            <radialGradient id="qvBaubleEmerald" cx="35%" cy="30%" r="65%">
              <stop offset="0%" stopColor="#A7F3D0" />
              <stop offset="50%" stopColor="#10B981" />
              <stop offset="100%" stopColor="#064E3B" />
            </radialGradient>
          </defs>

          {/* Sweeping pine bough swags */}
          <path
            d="M0,0 L1440,0 L1440,14 Q1320,34 1200,12 Q1080,36 960,12 Q840,34 720,12 Q600,36 480,12 Q360,34 240,12 Q120,36 0,14 Z"
            fill="url(#qvGarlandPine)"
            opacity="0.86"
          />
          {/* Frosted snow rim sitting lightly along upper pine swag */}
          <path
            d="M0,3 Q120,23 240,4 Q360,22 480,4 Q600,23 720,4 Q840,22 960,4 Q1080,23 1200,4 Q1320,22 1440,5"
            fill="none"
            stroke="#F8FAFC"
            strokeOpacity="0.48"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

          {/* Delicate hanging ornaments + warm fairy lights */}
          {[
            { x: 96, y: 42, r: 9.5, fill: 'url(#qvBaubleRed)', topY: 18 },
            { x: 240, y: 34, r: 8, fill: 'url(#qvBaubleGold)', topY: 11 },
            { x: 392, y: 44, r: 10, fill: 'url(#qvBaubleEmerald)', topY: 18 },
            { x: 550, y: 38, r: 8.5, fill: 'url(#qvBaubleRed)', topY: 15 },
            { x: 720, y: 33, r: 9.5, fill: 'url(#qvBaubleGold)', topY: 11 },
            { x: 890, y: 44, r: 9, fill: 'url(#qvBaubleRed)', topY: 18 },
            { x: 1048, y: 38, r: 8.5, fill: 'url(#qvBaubleEmerald)', topY: 15 },
            { x: 1200, y: 34, r: 8.5, fill: 'url(#qvBaubleGold)', topY: 11 },
            { x: 1344, y: 44, r: 10, fill: 'url(#qvBaubleRed)', topY: 18 },
          ].map((b, i) => (
            <g key={i} className="qv-bauble-sway" style={{ animationDelay: `${i * 0.45}s` }}>
              <line
                x1={b.x}
                y1={b.topY}
                x2={b.x}
                y2={b.y - b.r}
                stroke="#FDE68A"
                strokeOpacity="0.65"
                strokeWidth="1.2"
              />
              <rect
                x={b.x - 2.5}
                y={b.y - b.r - 2.5}
                width="5"
                height="3.5"
                rx="1"
                fill="#FBBF24"
              />
              <circle cx={b.x} cy={b.y} r={b.r} fill={b.fill} />
              <circle cx={b.x - b.r * 0.3} cy={b.y - b.r * 0.3} r={b.r * 0.22} fill="#FFFFFF" opacity="0.55" />
            </g>
          ))}

          {/* Twinkling warm fairy lights */}
          {[60, 165, 310, 470, 635, 795, 965, 1125, 1280, 1395].map((lx, i) => (
            <g key={lx}>
              <circle
                cx={lx}
                cy={16 + (i % 2) * 5}
                r="5.5"
                fill={i % 2 === 0 ? '#FDE047' : '#FCA5A5'}
                opacity="0.22"
              />
              <circle
                cx={lx}
                cy={16 + (i % 2) * 5}
                r="2.4"
                fill={i % 2 === 0 ? '#FEF08A' : '#FECACA'}
                className="qv-fairy-twinkle"
                style={{ animationDelay: `${i * 0.35}s` }}
              />
            </g>
          ))}
        </svg>

        {/* Bottom pine tree silhouettes & snow-capped rolling ridge */}
        <svg
          viewBox="0 0 1440 240"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-55"
        >
          <defs>
            <linearGradient id="qvSnowHill" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0F2924" stopOpacity="0.88" />
              <stop offset="50%" stopColor="#12382F" stopOpacity="0.82" />
              <stop offset="100%" stopColor="#1B192E" stopOpacity="0.9" />
            </linearGradient>
          </defs>
          <path
            d="M0,185 C220,150 410,168 640,182 C870,196 1120,142 1440,174 L1440,240 L0,240 Z"
            fill="url(#qvSnowHill)"
          />
          <path
            d="M0,185 C220,150 410,168 640,182 C870,196 1120,142 1440,174"
            fill="none"
            stroke="#E2E8F0"
            strokeOpacity="0.32"
            strokeWidth="2.5"
          />
          {/* Subtle winter pine silhouettes on far right background */}
          {[
            { x: 1210, y: 175, s: 1.05 },
            { x: 1252, y: 168, s: 1.28 },
            { x: 1300, y: 176, s: 0.96 },
            { x: 1352, y: 164, s: 1.35 },
            { x: 1398, y: 174, s: 1.02 },
          ].map((tree, idx) => (
            <g
              key={idx}
              transform={`translate(${tree.x}, ${tree.y}) scale(${tree.s})`}
              opacity="0.58"
            >
              <polygon points="0,-46 -18,-18 -9,-18 -23,4 -11,4 -27,26 27,26 11,4 23,4 9,-18 18,-18" fill="#064E3B" />
              <polygon points="0,-46 -10,-31 10,-31" fill="#E2E8F0" opacity="0.45" />
            </g>
          ))}
        </svg>

        {/* Decorative holly & golden star accent in top-right Hero corner */}
        <svg
          viewBox="0 0 80 80"
          className="hidden sm:block absolute right-6 top-6 h-12 w-12 opacity-65"
          fill="none"
        >
          <path d="M40 8l4.5 13.5H58l-11 8 4.2 13.5L40 35l-11.2 8 4.2-13.5-11-8h13.5L40 8z" fill="#FBBF24" opacity="0.7" />
          <circle cx="28" cy="56" r="4.5" fill="#DC2626" />
          <circle cx="37" cy="60" r="4.5" fill="#EF4444" />
          <circle cx="33" cy="51" r="4" fill="#B91C1C" />
        </svg>
      </div>
    );
  }

  if (theme === 'tahun_baru') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg viewBox="0 0 1440 200" preserveAspectRatio="none" className="h-full w-full opacity-55">
          {[
            { cx: 1180, cy: 58, r: 34, color: '#FBBF24' },
            { cx: 1320, cy: 88, r: 24, color: '#38BDF8' },
            { cx: 210, cy: 48, r: 22, color: '#F59E0B' },
          ].map((fw, idx) => (
            <g key={idx} stroke={fw.color} strokeOpacity="0.45" strokeWidth="1.4">
              {Array.from({ length: 12 }).map((_, ray) => {
                const rad = (ray * Math.PI) / 6;
                return (
                  <line
                    key={ray}
                    x1={fw.cx + Math.cos(rad) * (fw.r * 0.25)}
                    y1={fw.cy + Math.sin(rad) * (fw.r * 0.25)}
                    x2={fw.cx + Math.cos(rad) * fw.r}
                    y2={fw.cy + Math.sin(rad) * fw.r}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      </div>
    );
  }

  if (theme === 'imlek') {
    return (
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="h-full w-full opacity-75">
          {[140, 1300].map((lx, idx) => (
            <g key={idx} className="qv-bauble-sway">
              <line x1={lx} y1="0" x2={lx} y2="26" stroke="#FACC15" strokeWidth="1.5" />
              <rect x={lx - 8} y="24" width="16" height="4" rx="1" fill="#FBBF24" />
              <ellipse cx={lx} cy="48" rx="18" ry="21" fill="#DC2626" stroke="#FACC15" strokeWidth="1.5" />
              <rect x={lx - 8} y="68" width="16" height="4" rx="1" fill="#FBBF24" />
              <line x1={lx} y1="72" x2={lx} y2="90" stroke="#FACC15" strokeWidth="1.5" />
            </g>
          ))}
        </svg>
      </div>
    );
  }

  // Idul Fitri crescent & lantern glow
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="h-full w-full opacity-70">
        <path
          d="M1326 24a24 24 0 1 0 22 33 19 19 0 1 1-22-33z"
          fill="#FBBF24"
          opacity="0.72"
        />
        <polygon points="1364,28 1367,36 1375,36 1369,41 1371,49 1364,44 1357,49 1359,41 1353,36 1361,36" fill="#FDE047" opacity="0.75" />
      </svg>
    </div>
  );
});
FestiveHeroDecor.displayName = 'FestiveHeroDecor';

interface HolidayThemeSwitcherProps {
  activeTheme: HolidayThemeId;
  ambientEnabled: boolean;
  onSelectTheme: (theme: HolidayThemeId) => void;
  onToggleAmbient: () => void;
}

export const HolidayThemeSwitcher: React.FC<HolidayThemeSwitcherProps> = React.memo(
  ({ activeTheme, ambientEnabled, onSelectTheme, onToggleAmbient }) => {
    const iconFor = useMemo(
      () => ({
        natal: Snowflake,
        tahun_baru: Sparkles,
        imlek: Flame,
        idul_fitri: Moon,
        default: Monitor,
      }),
      []
    );

    return (
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Pilih Tema Hari Besar"
          className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-white/15 bg-[#090F18]/85 p-1 backdrop-blur-sm"
        >
          {HOLIDAY_THEMES.map((item) => {
            const Icon = iconFor[item.id];
            const isSelected = activeTheme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTheme(item.id)}
                title={item.greeting}
                aria-pressed={isSelected}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? item.id === 'natal'
                      ? 'qv-snow-cap-sm bg-gradient-to-r from-red-600 to-emerald-700 text-white shadow-sm'
                      : item.id === 'tahun_baru'
                      ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                      : item.id === 'imlek'
                      ? 'bg-red-600/35 text-amber-200 border border-amber-400/40'
                      : item.id === 'idul_fitri'
                      ? 'bg-emerald-600/35 text-amber-200 border border-emerald-400/40'
                      : 'bg-slate-800 text-slate-50'
                    : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Icon
                  className={`h-3 w-3 shrink-0 ${
                    isSelected && item.id === 'natal' ? 'text-sky-100' : ''
                  }`}
                />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {activeTheme !== 'default' && (
          <button
            type="button"
            onClick={onToggleAmbient}
            aria-pressed={ambientEnabled}
            title={
              ambientEnabled
                ? 'Nonaktifkan efek partikel hari besar'
                : 'Aktifkan efek partikel hari besar'
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              ambientEnabled
                ? activeTheme === 'natal'
                  ? 'qv-snow-cap-sm border-sky-300/40 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'border-white/15 bg-[#090F18]/80 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Snowflake className="h-3 w-3 shrink-0" />
            <span>
              {activeTheme === 'natal'
                ? ambientEnabled
                  ? 'Salju Aktif'
                  : 'Salju Mati'
                : ambientEnabled
                ? 'Efek Aktif'
                : 'Efek Mati'}
            </span>
          </button>
        )}
      </div>
    );
  }
);
HolidayThemeSwitcher.displayName = 'HolidayThemeSwitcher';
