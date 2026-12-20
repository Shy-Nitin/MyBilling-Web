import React from "react";
import { LucideIcon, TrendingUp, TrendingDown } from "lucide-react";
import { cn } from "../../lib/utils";

interface MetricCardProps {
  title: string;
  value: string;
  icon: LucideIcon;
  change?: number;
  changeLabel?: string;
  badge?: string;
  subtitle?: string;
  iconBgColor?: string;
  iconColor?: string;
  className?: string;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  value,
  icon: Icon,
  change,
  changeLabel = "vs yesterday",
  badge,
  subtitle,
  iconBgColor = "bg-primary-fixed/40",
  iconColor = "text-primary",
  className,
}) => {
  const isPositive = change !== undefined && change >= 0;

  return (
    <div
      className={cn(
        "bg-surface-container-lowest p-space-lg rounded-xl shadow-sm border border-slate-200/60 hover:shadow-md transition-shadow flex flex-col justify-between min-w-0 overflow-hidden",
        className
      )}
    >
      <div className="min-w-0">
        <div className="flex items-start justify-between gap-2.5">
          <span className="min-w-0 flex-1 font-label-badge text-label-badge text-secondary uppercase tracking-wider leading-snug">
            {title}
          </span>
          <div
            className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-sm",
              iconBgColor,
              iconColor
            )}
          >
            <Icon className="w-4 h-4" />
          </div>
        </div>
        <div
          className="font-mono font-bold text-xl 2xl:text-2xl text-on-surface tracking-tight leading-tight tabular-nums mt-2 truncate"
          title={value}
        >
          {value}
        </div>
      </div>

      <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 min-w-0">
        {change !== undefined ? (
          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 font-body-sm text-body-sm min-w-0">
            <span
              className={cn(
                "flex items-center gap-0.5 font-semibold shrink-0",
                isPositive ? "text-tertiary" : "text-error"
              )}
            >
              {isPositive ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              {isPositive ? `+${change}%` : `${change}%`}
            </span>
            <span className="text-secondary truncate">{changeLabel}</span>
          </div>
        ) : badge ? (
          <span className="px-2 py-0.5 bg-amber-50 text-amber-800 text-[11px] font-semibold rounded border border-amber-200 truncate max-w-full">
            {badge}
          </span>
        ) : subtitle ? (
          <span className="text-secondary font-body-sm text-body-sm truncate">{subtitle}</span>
        ) : (
          <div />
        )}
      </div>
    </div>
  );
};
