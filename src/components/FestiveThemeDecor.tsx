import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Monitor,
  Snowflake,
  Sparkles,
  X,
} from 'lucide-react';
import {
  findActiveEventForDateKey,
  formatIndonesianDateKey,
  formatMultiCalendarToday,
  getEventsTouchingCalendarMonth,
  getOfficialHolidaysForYear,
  toLocalDateKey,
  type HolidayDesignPreference,
  type HolidayEventThemeId,
  type HolidayThemeId,
  type ScheduledHolidayResolution,
} from '../utils/festiveTheme';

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

          <path
            d="M0,0 L1440,0 L1440,14 Q1320,34 1200,12 Q1080,36 960,12 Q840,34 720,12 Q600,36 480,12 Q360,34 240,12 Q120,36 0,14 Z"
            fill="url(#qvGarlandPine)"
            opacity="0.86"
          />
          <path
            d="M0,3 Q120,23 240,4 Q360,22 480,4 Q600,23 720,4 Q840,22 960,4 Q1080,23 1200,4 Q1320,22 1440,5"
            fill="none"
            stroke="#F8FAFC"
            strokeOpacity="0.48"
            strokeWidth="2.4"
            strokeLinecap="round"
          />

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
              <circle
                cx={b.x - b.r * 0.3}
                cy={b.y - b.r * 0.3}
                r={b.r * 0.22}
                fill="#FFFFFF"
                opacity="0.55"
              />
            </g>
          ))}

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
              <polygon
                points="0,-46 -18,-18 -9,-18 -23,4 -11,4 -27,26 27,26 11,4 23,4 9,-18 18,-18"
                fill="#064E3B"
              />
              <polygon points="0,-46 -10,-31 10,-31" fill="#E2E8F0" opacity="0.45" />
            </g>
          ))}
        </svg>

        <svg
          viewBox="0 0 80 80"
          className="hidden sm:block absolute right-6 top-6 h-12 w-12 opacity-65"
          fill="none"
        >
          <path
            d="M40 8l4.5 13.5H58l-11 8 4.2 13.5L40 35l-11.2 8 4.2-13.5-11-8h13.5L40 8z"
            fill="#FBBF24"
            opacity="0.7"
          />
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

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg viewBox="0 0 1440 160" preserveAspectRatio="none" className="h-full w-full opacity-70">
        <path
          d="M1326 24a24 24 0 1 0 22 33 19 19 0 1 1-22-33z"
          fill="#FBBF24"
          opacity="0.72"
        />
        <polygon
          points="1364,28 1367,36 1375,36 1369,41 1371,49 1364,44 1357,49 1359,41 1353,36 1361,36"
          fill="#FDE047"
          opacity="0.75"
        />
      </svg>
    </div>
  );
});
FestiveHeroDecor.displayName = 'FestiveHeroDecor';

interface HolidayCalendarControlsProps {
  resolution: ScheduledHolidayResolution;
  ambientEnabled: boolean;
  onTogglePreference: (nextPref: HolidayDesignPreference) => void;
  onToggleAmbient: () => void;
  onOpenCalendar: () => void;
}

export const HolidayCalendarControls: React.FC<HolidayCalendarControlsProps> = React.memo(
  ({
    resolution,
    ambientEnabled,
    onTogglePreference,
    onToggleAmbient,
    onOpenCalendar,
  }) => {
    const { activeEvent, effectiveTheme, preference, nextEvent, daysUntilNext } = resolution;
    const isNatalActive = effectiveTheme === 'natal';

    return (
      <div className="flex flex-wrap items-center gap-2">
        {/* Button to inspect the real multi-calendar event schedule */}
        <button
          type="button"
          onClick={onOpenCalendar}
          title="Lihat kalender resmi hari besar & jadwal tema otomatis"
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            isNatalActive
              ? 'qv-snow-cap-sm border-amber-300/45 bg-[#091815]/90 text-amber-100 hover:border-amber-300'
              : 'border-white/15 bg-[#090F18]/85 text-slate-200 hover:border-white/35 hover:text-white'
          }`}
        >
          <Calendar className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span>Kalender Event</span>
          {activeEvent ? (
            <span className="text-slate-400">· {activeEvent.name.split(' ')[0]}</span>
          ) : nextEvent && daysUntilNext !== null ? (
            <span className="text-slate-400 tabular-nums">· H-{daysUntilNext}</span>
          ) : null}
        </button>

        {/* Opt-out / restore automatic holiday design */}
        {activeEvent && (
          <button
            type="button"
            onClick={() =>
              onTogglePreference(preference === 'standard' ? 'auto' : 'standard')
            }
            title={
              preference === 'standard'
                ? `Kembalikan desain otomatis ${activeEvent.name}`
                : 'Nonaktifkan dekorasi hari raya dan gunakan desain standar website'
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              preference === 'standard'
                ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'border-white/15 bg-[#090F18]/85 text-slate-200 hover:border-white/35 hover:text-white'
            }`}
          >
            {preference === 'standard' ? (
              <>
                <Sparkles className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                <span>Aktifkan Tema {activeEvent.name.replace(/\s+\d{4}$/, '')}</span>
              </>
            ) : (
              <>
                <Monitor className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                <span>Mode Standar</span>
              </>
            )}
          </button>
        )}

        {/* Ambient snow / sparkle toggle only when festive theme is rendered */}
        {effectiveTheme !== 'default' && (
          <button
            type="button"
            onClick={onToggleAmbient}
            aria-pressed={ambientEnabled}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              ambientEnabled
                ? isNatalActive
                  ? 'qv-snow-cap-sm border-sky-300/40 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                : 'border-white/15 bg-[#090F18]/85 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Snowflake className="h-3.5 w-3.5 shrink-0" />
            <span>
              {isNatalActive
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
HolidayCalendarControls.displayName = 'HolidayCalendarControls';

function getEventBadgeStyle(themeId: HolidayEventThemeId): {
  cellBg: string;
  dotColor: string;
  badgeClass: string;
  label: string;
} {
  switch (themeId) {
    case 'natal':
      return {
        cellBg: 'bg-red-500/20 border-red-400/45 text-red-100',
        dotColor: 'bg-red-400',
        badgeClass: 'text-red-300',
        label: 'Natal',
      };
    case 'tahun_baru':
      return {
        cellBg: 'bg-amber-500/20 border-amber-400/45 text-amber-100',
        dotColor: 'bg-amber-400',
        badgeClass: 'text-amber-300',
        label: 'Tahun Baru',
      };
    case 'imlek':
      return {
        cellBg: 'bg-rose-500/20 border-amber-400/45 text-amber-100',
        dotColor: 'bg-amber-300',
        badgeClass: 'text-rose-300',
        label: 'Imlek',
      };
    case 'idul_fitri':
      return {
        cellBg: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-100',
        dotColor: 'bg-emerald-400',
        badgeClass: 'text-emerald-300',
        label: 'Idul Fitri',
      };
  }
}

const WEEKDAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export const HolidayCalendarModal: React.FC<{
  open: boolean;
  onClose: () => void;
  resolution: ScheduledHolidayResolution;
  onTogglePreference: (nextPref: HolidayDesignPreference) => void;
}> = ({ open, onClose, resolution, onTogglePreference }) => {
  const now = useMemo(() => new Date(), [open]);
  const [viewYear, setViewYear] = useState<number>(() => now.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => now.getMonth());

  const multiCalToday = useMemo(() => formatMultiCalendarToday(now), [now]);

  const monthTitle = useMemo(() => {
    return new Date(viewYear, viewMonth, 1).toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth]);

  const monthCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const jsDay = firstOfMonth.getDay(); // 0=Sun..6=Sat
    const leadingBlanks = (jsDay + 6) % 7; // Convert to Monday-first
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: Array<{
      key: string;
      dayNum: number | null;
      dateKey: string | null;
      event: ReturnType<typeof findActiveEventForDateKey>;
      isPeakDay: boolean;
      isToday: boolean;
    }> = [];

    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({
        key: `blank-${i}`,
        dayNum: null,
        dateKey: null,
        event: null,
        isPeakDay: false,
        isToday: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const ev = findActiveEventForDateKey(dateKey);
      cells.push({
        key: dateKey,
        dayNum: d,
        dateKey,
        event: ev,
        isPeakDay: Boolean(ev && ev.eventDateKey === dateKey),
        isToday: dateKey === resolution.todayKey,
      });
    }
    return cells;
  }, [viewYear, viewMonth, resolution.todayKey]);

  const monthEvents = useMemo(
    () => getEventsTouchingCalendarMonth(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const scheduleYearEvents = useMemo(
    () => getOfficialHolidaysForYear(viewYear),
    [viewYear]
  );

  if (!open) return null;

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const resetToToday = () => {
    const cur = new Date();
    setViewYear(cur.getFullYear());
    setViewMonth(cur.getMonth());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kalender Resmi Hari Besar Quenvora"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-[#0F1623] p-5 sm:p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-amber-300 shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-50">
                Kalender Resmi Hari Besar &amp; Tema Otomatis
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Sistem otomatis mengganti nuansa website mengikuti kalender Masehi, Lunar (Imlek), dan Hijriah (Idul Fitri), lalu kembali ke mode standar di luar periode acara.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup kalender event"
            className="rounded-lg border border-slate-700 bg-[#090D16] p-1.5 text-slate-300 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Multi-Calendar Readout */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
            <p className="text-[11px] text-slate-400">Kalender Masehi Hari Ini</p>
            <p className="font-mono text-xs font-semibold text-slate-100">{multiCalToday.gregorian}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
            <p className="text-[11px] text-slate-400">Kalender Hijriah Resmi</p>
            <p className="font-mono text-xs font-semibold text-emerald-300">{multiCalToday.hijri}</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-1">
            <p className="text-[11px] text-slate-400">Kalender Lunar (Imlek)</p>
            <p className="font-mono text-xs font-semibold text-amber-300">{multiCalToday.lunar}</p>
          </div>
        </div>

        {/* Current Automatic Status + Preference Switch */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3">
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-slate-100">
              {resolution.activeEvent
                ? resolution.preference === 'standard'
                  ? `Mode Standar Dipilih Manual (Event Kalender: ${resolution.activeEvent.name})`
                  : `Tema Otomatis Aktif: ${resolution.activeEvent.name}`
                : 'Mode Standar Otomatis (Di Luar Jadwal Hari Besar)'}
            </p>
            <p className="text-slate-400">
              {resolution.activeEvent
                ? `Periode aktif ${formatIndonesianDateKey(resolution.activeEvent.startDateKey)} s/d ${formatIndonesianDateKey(resolution.activeEvent.endDateKey)}.`
                : resolution.nextEvent
                ? `Event berikutnya: ${resolution.nextEvent.name} mulai ${formatIndonesianDateKey(
                    resolution.nextEvent.startDateKey
                  )} (${resolution.daysUntilNext} hari lagi).`
                : 'Semua event mengikuti tanggal resmi.'}
            </p>
          </div>

          {resolution.activeEvent && (
            <button
              type="button"
              onClick={() =>
                onTogglePreference(resolution.preference === 'standard' ? 'auto' : 'standard')
              }
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap"
            >
              {resolution.preference === 'standard'
                ? 'Aktifkan Kembali Tema Event'
                : 'Gunakan Desain Standar'}
            </button>
          )}
        </div>

        {/* Interactive Monthly Calendar Grid */}
        <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-100 capitalize">
              {monthTitle}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Bulan sebelumnya"
                className="rounded border border-slate-700 bg-[#0F1623] p-1.5 text-slate-300 hover:text-white"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={resetToToday}
                className="rounded border border-slate-700 bg-[#0F1623] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Bulan berikutnya"
                className="rounded border border-slate-700 bg-[#0F1623] p-1.5 text-slate-300 hover:text-white"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center font-mono text-[11px] text-slate-400">
            {WEEKDAY_HEADERS.map((wd) => (
              <div key={wd} className="py-1 font-semibold">
                {wd}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5 font-mono text-xs tabular-nums">
            {monthCells.map((cell) => {
              if (!cell.dayNum) {
                return <div key={cell.key} className="h-10 rounded-md" />;
              }
              const badge = cell.event ? getEventBadgeStyle(cell.event.themeId) : null;
              return (
                <div
                  key={cell.key}
                  title={
                    cell.event
                      ? `${cell.dayNum}: ${cell.event.name} (${cell.event.ruleSummary})`
                      : `${cell.dateKey}: Desain Standar`
                  }
                  className={`relative flex h-10 flex-col items-center justify-center rounded-md border transition-colors ${
                    badge
                      ? badge.cellBg
                      : 'border-slate-800/80 bg-[#0F1623]/70 text-slate-300'
                  } ${cell.isToday ? 'ring-2 ring-sky-400 font-bold text-white' : ''}`}
                >
                  <span>{cell.dayNum}</span>
                  {cell.isPeakDay && badge && (
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 h-1.5 w-1.5 rounded-full ${badge.dotColor}`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {monthEvents.length > 0 ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-2.5 text-[11px] text-slate-300">
              {monthEvents.map((ev) => {
                const st = getEventBadgeStyle(ev.themeId);
                return (
                  <span key={ev.id} className="inline-flex items-center gap-1.5">
                    <span className={`h-2 w-2 rounded-full ${st.dotColor}`} />
                    <span className={st.badgeClass}>
                      {ev.name}:{' '}
                      <strong className="font-mono text-slate-200">
                        {formatIndonesianDateKey(ev.startDateKey, { day: 'numeric', month: 'short' })} –{' '}
                        {formatIndonesianDateKey(ev.endDateKey, { day: 'numeric', month: 'short' })}
                      </strong>
                    </span>
                  </span>
                );
              })}
            </div>
          ) : (
            <p className="border-t border-slate-800 pt-2.5 text-[11px] text-slate-400">
              Tidak ada jadwal hari besar pada bulan ini — website otomatis menampilkan desain standar.
            </p>
          )}
        </div>

        {/* Full Official Schedule List for Selected Year */}
        <div className="space-y-2.5">
          <h3 className="font-display text-xs font-semibold text-slate-200">
            Jadwal Otomatis Hari Besar Resmi Tahun {viewYear}
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {scheduleYearEvents.map((ev) => {
              const st = getEventBadgeStyle(ev.themeId);
              const isCurrentlyActive = resolution.activeEvent?.id === ev.id;
              const isPast = ev.endDateKey < resolution.todayKey;
              return (
                <div
                  key={ev.id}
                  className={`rounded-lg border bg-[#090D16] p-3 space-y-1 ${
                    isCurrentlyActive ? 'border-amber-400/60' : 'border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-semibold ${st.badgeClass}`}>{ev.name}</span>
                    <span className="font-mono text-[10px] text-slate-300">
                      {isCurrentlyActive ? 'Aktif Sekarang' : isPast ? 'Selesai' : 'Terjadwal'}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-200 tabular-nums">
                    Tema Aktif: {formatIndonesianDateKey(ev.startDateKey)} s/d{' '}
                    {formatIndonesianDateKey(ev.endDateKey)}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Hari-H: {formatIndonesianDateKey(ev.eventDateKey)} · {ev.calendarBasis}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
