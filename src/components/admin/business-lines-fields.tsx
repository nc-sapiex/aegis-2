"use client";

import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  BUSINESS_LINE_FLAGS,
  LOAN_PRODUCTS,
  type BusinessLines,
} from "@/lib/branch-profile";

interface BusinessLinesFieldsProps {
  value: BusinessLines;
  onChange: (next: BusinessLines) => void;
}

/**
 * The business-lines section of the branch profile dialog: one switch per
 * line of business and a tick box per loan product. Branch-gated library
 * modules match on these when an engagement is created.
 */
export function BusinessLinesFields({
  value,
  onChange,
}: BusinessLinesFieldsProps) {
  const toggleLoanProduct = (token: string, checked: boolean) => {
    const others = value.loanProducts.filter((t) => t !== token);
    onChange({
      ...value,
      loanProducts: checked ? [...others, token] : others,
    });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {BUSINESS_LINE_FLAGS.map((flag) => {
          const id = `business-line-${flag.field}`;
          return (
            <div key={flag.field} className="flex items-center justify-between">
              <Label htmlFor={id}>{flag.label}</Label>
              <Switch
                id={id}
                checked={value[flag.field]}
                onCheckedChange={(checked) =>
                  onChange({ ...value, [flag.field]: checked })
                }
              />
            </div>
          );
        })}
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Loan products</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {LOAN_PRODUCTS.map((product) => {
            const id = `loan-product-${product.token}`;
            return (
              <div key={product.token} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={value.loanProducts.includes(product.token)}
                  onCheckedChange={(checked) =>
                    toggleLoanProduct(product.token, checked === true)
                  }
                />
                <Label htmlFor={id} className="font-normal">
                  {product.label}
                </Label>
              </div>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
