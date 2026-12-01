import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ProfitAnalyticsChart } from "../components/ProfitAnalyticsChart";
import { MarginBreakdownTable } from "../components/MarginBreakdownTable";
import { ProfitOverviewCard } from "../components/ProfitOverviewCard";
import { InvoiceProfitTable } from "../components/InvoiceProfitTable";
import { MyBillingLoader } from "../../../components/common/MyBillingLoader";
import { ConfirmDialog } from "../../../components/common/ConfirmDialog";
import { reportService } from "../services/reportService";
import { useAuth } from "../../../context/AuthContext";
import { getTenantKey } from "../../../lib/queryClient";

export const ReportsPage: React.FC = () => {
  const { user, activeWorkspace } = useAuth();
  const tenantKey = getTenantKey(user, activeWorkspace);
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<{ title: string; message: string } | null>(null);

  const { data: trends = [], isLoading: loadingTrends } = useQuery({
    queryKey: ["reports", tenantKey, "trends"],
    queryFn: () => reportService.getProfitTrends(),
    staleTime: 3 * 60_000,
    gcTime: 10 * 60_000,
  });

  const { data: margins = [] } = useQuery({
    queryKey: ["reports", tenantKey, "margins"],
    queryFn: () => reportService.getCategoryMargins(),
    staleTime: 3 * 60_000,
    gcTime: 10 * 60_000,
  });

  const { data: profitInvoices = [], isLoading: loadingInvoices } = useQuery({
    queryKey: ["reports", tenantKey, "breakdown"],
    queryFn: () => reportService.getProfitBreakdown(),
    staleTime: 3 * 60_000,
    gcTime: 10 * 60_000,
  });

  const refreshReports = () => {
    queryClient.invalidateQueries({ queryKey: ["reports", tenantKey] });
  };

  if ((loadingTrends || loadingInvoices) && trends.length === 0 && profitInvoices.length === 0) {
    return <MyBillingLoader message="Loading profitability intelligence..." />;
  }

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* High-Fidelity Multi-Line Analytics Chart */}
      <ProfitAnalyticsChart data={trends} />

      {/* Invoice-Wise Realtime Profitability Audit Table with PDF download */}
      <InvoiceProfitTable invoices={profitInvoices} onRefresh={refreshReports} />

      {/* 2-Column Split: Category Margins (8) & Profit Overview (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg">
        <div className="lg:col-span-8">
          <MarginBreakdownTable margins={margins} />
        </div>
        <div className="lg:col-span-4 flex flex-col gap-space-md">
          <ProfitOverviewCard profitData={profitInvoices} />

          <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm border border-slate-200/70">
            <h4 className="font-semibold text-xs text-slate-900 mb-1">
              Confidential Audit Packages
            </h4>
            <p className="text-[11px] text-slate-500 mb-3">
              Wholesale trading statements and cost of goods reconciliation.
            </p>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setNotice({
                    title: "Reconciliation Exported",
                    message: "Confidential Cost vs Revenue Reconciliation (CSV) is prepared.",
                  })
                }
                className="w-full py-1.5 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded text-xs font-semibold text-slate-700 text-left transition-colors flex justify-between items-center"
              >
                <span>Cost & Margin Reconciliation</span>
                <span className="font-mono text-[10px] text-teal-700 font-bold">CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setNotice({
                    title: "P&L Statement Prepared",
                    message: "Annual Profit & Loss statement export is ready.",
                  })
                }
                className="w-full py-1.5 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded text-xs font-semibold text-slate-700 text-left transition-colors flex justify-between items-center"
              >
                <span>Annual Trading P&L Summary</span>
                <span className="font-mono text-[10px] text-slate-400">PDF</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={!!notice}
        onClose={() => setNotice(null)}
        title={notice?.title || "Report Ready"}
        message={notice?.message || ""}
        confirmText="OK"
        variant="info"
        hideCancel
      />
    </div>
  );
};
