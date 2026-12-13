"use client";

import { useState } from "react";
import { toast } from "sonner";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowRight,
  FlaskConical,
  RotateCcw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  simulatePlan,
  type SimulationResult,
} from "@/actions/audit-plans/simulate-plan";
import { RiskRating } from "@/components/ram/risk-rating";
import {
  isRiskRating,
  RISK_RATINGS,
  riskRatingLabel,
  type RiskRating as RiskRatingValue,
} from "@/lib/ram-risk-matrix";

/** Select needs a non-empty value for "leave this branch alone". */
const NO_CHANGE = "NO_CHANGE";

type Branch = {
  id: string;
  code: string;
  name: string;
  rating: RiskRatingValue;
};

interface WhatIfSimulatorProps {
  branches: Branch[];
}

/**
 * Get fiscal year options (current FY and next 2 FYs).
 */
function getFiscalYearOptions(): string[] {
  const now = new Date();
  const month = now.getMonth();
  const year = now.getFullYear();
  const fyYear = month < 3 ? year - 1 : year;

  return [
    `${fyYear}-${String(fyYear + 1).slice(2)}`,
    `${fyYear + 1}-${String(fyYear + 2).slice(2)}`,
    `${fyYear + 2}-${String(fyYear + 3).slice(2)}`,
  ];
}

/**
 * What-If Simulation Panel (R53)
 *
 * Allows users to hypothetically change branch risk ratings and see the
 * impact on audit scheduling — frequencies and dates.
 * Read-only simulation; no database changes.
 */
export function WhatIfSimulator({ branches }: WhatIfSimulatorProps) {
  const fiscalYearOptions = getFiscalYearOptions();
  const [selectedFY, setSelectedFY] = useState(fiscalYearOptions[0]);
  const [overrides, setOverrides] = useState<Map<string, RiskRatingValue>>(
    new Map(),
  );
  const [results, setResults] = useState<SimulationResult[] | null>(null);
  const [summary, setSummary] = useState<{
    totalBranches: number;
    branchesAffected: number;
    highRiskOriginal: number;
    highRiskSimulated: number;
    mediumRiskOriginal: number;
    mediumRiskSimulated: number;
    lowRiskOriginal: number;
    lowRiskSimulated: number;
  } | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  const handleRatingChange = (branchId: string, value: string) => {
    const newOverrides = new Map(overrides);
    if (isRiskRating(value)) {
      newOverrides.set(branchId, value);
    } else {
      newOverrides.delete(branchId);
    }
    setOverrides(newOverrides);
  };

  const handleSimulate = async () => {
    if (overrides.size === 0) {
      toast.error("Change at least one branch's rating to simulate.");
      return;
    }

    setIsSimulating(true);
    setResults(null);
    setSummary(null);

    try {
      const result = await simulatePlan({
        fiscalYear: selectedFY,
        overrides: Array.from(overrides.entries()).map(
          ([branchId, rating]) => ({
            branchId,
            rating,
          }),
        ),
      });

      if (result.success && result.data) {
        setResults(result.data.results);
        setSummary(result.data.summary);
        toast.success(
          `Simulation complete — ${result.data.summary.branchesAffected} branch(es) affected`,
        );
      } else {
        toast.error(result.error || "Simulation failed");
      }
    } catch {
      toast.error("An unexpected error occurred");
    } finally {
      setIsSimulating(false);
    }
  };

  const handleReset = () => {
    setOverrides(new Map());
    setResults(null);
    setSummary(null);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5" />
          What-If Simulation
        </CardTitle>
        <CardDescription>
          Change branch risk ratings and see how the audit plan would change. No
          changes are saved — this is a read-only planning tool.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Controls */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="space-y-2">
            <label htmlFor="simFY" className="text-sm font-medium">
              Fiscal Year
            </label>
            <Select value={selectedFY} onValueChange={setSelectedFY}>
              <SelectTrigger id="simFY" className="w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {fiscalYearOptions.map((fy) => (
                  <SelectItem key={fy} value={fy}>
                    FY {fy}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex gap-2">
            <Button
              onClick={handleSimulate}
              disabled={isSimulating || overrides.size === 0}
            >
              {isSimulating ? "Simulating..." : "Run Simulation"}
            </Button>
            {(overrides.size > 0 || results) && (
              <Button variant="outline" onClick={handleReset}>
                <RotateCcw className="mr-2 h-4 w-4" />
                Reset
              </Button>
            )}
          </div>
        </div>

        {/* Branch Score Overrides */}
        <div>
          <h4 className="mb-3 text-sm font-medium">
            Change Risk Ratings ({overrides.size} override
            {overrides.size !== 1 ? "s" : ""})
          </h4>
          <div className="max-h-[300px] overflow-y-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead>Current Rating</TableHead>
                  <TableHead className="w-[190px]">Simulated Rating</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {branches.map((branch) => (
                  <TableRow key={branch.id}>
                    <TableCell>
                      <span className="font-medium">{branch.code}</span>{" "}
                      <span className="text-muted-foreground">
                        {branch.name}
                      </span>
                    </TableCell>
                    <TableCell>
                      <RiskRating rating={branch.rating} />
                    </TableCell>
                    <TableCell>
                      <Select
                        value={overrides.get(branch.id) ?? NO_CHANGE}
                        onValueChange={(value) =>
                          handleRatingChange(branch.id, value)
                        }
                      >
                        <SelectTrigger
                          aria-label={`Simulated rating for ${branch.code}`}
                          className="h-8 w-[160px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_CHANGE}>No change</SelectItem>
                          {RISK_RATINGS.map((rating) => (
                            <SelectItem key={rating} value={rating}>
                              {riskRatingLabel(rating)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Summary Cards */}
        {summary && (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Card>
              <CardContent className="pt-4">
                <div className="text-2xl font-bold">
                  {summary.branchesAffected}
                </div>
                <p className="text-muted-foreground text-xs">
                  Branches Affected
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-1">
                  <span className="text-destructive text-2xl font-bold">
                    {summary.highRiskOriginal}
                  </span>
                  <ArrowRight className="text-muted-foreground h-4 w-4" />
                  <span className="text-destructive text-2xl font-bold">
                    {summary.highRiskSimulated}
                  </span>
                </div>
                <p className="text-muted-foreground text-xs">High and Above</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-1">
                  <span className="text-2xl font-bold">
                    {summary.mediumRiskOriginal}
                  </span>
                  <ArrowRight className="text-muted-foreground h-4 w-4" />
                  <span className="text-2xl font-bold">
                    {summary.mediumRiskSimulated}
                  </span>
                </div>
                <p className="text-muted-foreground text-xs">Medium Risk</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="pt-4">
                <div className="flex items-center gap-1">
                  <span className="text-2xl font-bold text-green-600">
                    {summary.lowRiskOriginal}
                  </span>
                  <ArrowRight className="text-muted-foreground h-4 w-4" />
                  <span className="text-2xl font-bold text-green-600">
                    {summary.lowRiskSimulated}
                  </span>
                </div>
                <p className="text-muted-foreground text-xs">Low Risk</p>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Simulation Results */}
        {results && results.length > 0 && (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead className="text-center">Risk Rating</TableHead>
                  <TableHead className="text-center">Frequency (mo)</TableHead>
                  <TableHead className="text-center">Next Audit</TableHead>
                  <TableHead className="text-center">Impact</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((r) => (
                  <TableRow
                    key={r.branchId}
                    className={
                      r.changed ? "bg-yellow-50 dark:bg-yellow-950/20" : ""
                    }
                  >
                    <TableCell>
                      <span className="font-medium">{r.branchCode}</span>{" "}
                      <span className="text-muted-foreground">
                        {r.branchName}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      <RiskRating rating={r.originalRating} />
                      <ArrowRight className="text-muted-foreground mx-1 inline h-3 w-3" />
                      <RiskRating rating={r.simulatedRating} />
                    </TableCell>
                    <TableCell className="text-center">
                      <span className="text-muted-foreground">
                        {r.originalFrequency}
                      </span>
                      <ArrowRight className="text-muted-foreground mx-1 inline h-3 w-3" />
                      <span className="font-medium">
                        {r.simulatedFrequency}
                      </span>
                    </TableCell>
                    <TableCell className="text-center text-sm">
                      <span className="text-muted-foreground">
                        {format(new Date(r.originalNextAudit), "MMM yyyy")}
                      </span>
                      <ArrowRight className="text-muted-foreground mx-1 inline h-3 w-3" />
                      <span className="font-medium">
                        {format(new Date(r.simulatedNextAudit), "MMM yyyy")}
                      </span>
                    </TableCell>
                    <TableCell className="text-center">
                      {r.changed ? (
                        r.simulatedFrequency < r.originalFrequency ? (
                          <TrendingUp className="text-destructive inline h-4 w-4" />
                        ) : (
                          <TrendingDown className="inline h-4 w-4 text-green-600" />
                        )
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
