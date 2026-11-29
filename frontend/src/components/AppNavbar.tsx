import React from "react";
import { AppRoute, buildAppUrl, isPlainLeftClick, RouteQuery } from "../utils/routerUtils";

interface AppNavbarProps {
  currentRoute: AppRoute;
  activeQuery: RouteQuery;
  onNavigate: (route: AppRoute, query?: RouteQuery) => void;
  screenerCount?: number;
  matchRatePct?: number;
  meetsTarget?: boolean;
}

interface NavItemConfig {
  route: AppRoute;
  label: string;
  query?: RouteQuery;
  badge?: string | number;
  badgeTone?: "default" | "bull" | "warn";
}

export const AppNavbar: React.FC<AppNavbarProps> = ({
  currentRoute,
  activeQuery,
  onNavigate,
  screenerCount,
  matchRatePct,
  meetsTarget = true,
}) => {
  const items: NavItemConfig[] = [
    {
      route: "/",
      label: "ترمینال زنده",
      query: activeQuery,
    },
    {
      route: "/pulse",
      label: "نبض بازار",
    },
    {
      route: "/screener",
      label: "دیده‌بان کل بازار",
      badge: screenerCount && screenerCount > 0 ? screenerCount : undefined,
    },
    {
      route: "/scanner",
      label: "اسکنر استراتژی",
    },
    {
      route: "/payoff",
      label: "شبیه‌ساز سود و زیان",
      query: activeQuery,
    },
    {
      route: "/validation",
      label: "اعتبارسنجی داده‌ها",
      badge: matchRatePct !== undefined ? `${matchRatePct}%` : undefined,
      badgeTone: meetsTarget ? "bull" : "warn",
    },
  ];

  return (
    <nav
      aria-label="ناوبری اصلی"
      data-testid="app-navbar"
      className="inline-flex max-w-full overflow-x-auto flex-nowrap items-center bg-[#080C17] border border-[#1E293B]/85 rounded-md p-0.5 gap-0.5"
    >
      {items.map((item) => {
        const active = currentRoute === item.route;
        const href = buildAppUrl(item.route, item.query);
        const badgeCls = active
          ? "bg-[#00D294]/20 text-[#A7F3D0] border-[#00D294]/35 font-semibold"
          : item.badgeTone === "bull"
          ? "bg-[#00D294]/15 text-[#00D294] border-[#00D294]/30"
          : item.badgeTone === "warn"
          ? "bg-[#FF667F]/15 text-[#FF667F] border-[#FF667F]/30"
          : "bg-[#141C2E] text-[#90A1B9] border-[#1E293B]";

        return (
          <a
            key={item.route}
            href={href}
            aria-current={active ? "page" : undefined}
            data-testid={`nav-link-${item.route === "/" ? "terminal" : item.route.slice(1)}`}
            onClick={(e) => {
              if (isPlainLeftClick(e)) {
                e.preventDefault();
                onNavigate(item.route, item.query ?? {});
              }
            }}
            className={`min-h-[40px] md:min-h-0 md:h-7 px-2 xl:px-2.5 shrink-0 rounded-md border text-[11px] xl:text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D294] ${
              active
                ? "bg-[#00D294]/[0.14] text-[#34F5B5] border-[#00D294]/45 shadow-[0_0_12px_-4px_rgba(0,210,148,0.35)]"
                : "border-transparent text-[#CBD5E1] hover:text-[#F8FAFC] hover:bg-[#141C2E]"
            }`}
          >
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className={`px-1.5 py-0 text-[10px] rounded-md border t-num ${badgeCls}`}>
                <bdi dir="ltr">{item.badge}</bdi>
              </span>
            )}
          </a>
        );
      })}
    </nav>
  );
};
