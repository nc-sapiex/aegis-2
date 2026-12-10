import Link from "next/link";
import { LINK } from "./styles";

/** Shown while the tenant runs on parameter version 0 (shipped defaults). */
export function DefaultParametersNotice() {
  return (
    <p className="border-l-2 border-[color:hsl(var(--warning))] pl-3 text-[13px]">
      <span className="text-[color:hsl(var(--warning))]">
        Parameter version 0.
      </span>{" "}
      These are the shipped defaults. The bank has not confirmed them against
      the current RBI Master Circular on IRAC for UCBs.{" "}
      <Link href="/irac/parameters" className={LINK}>
        Review and publish parameters
      </Link>
    </p>
  );
}
