import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** "$25" for whole amounts, "$22.50" otherwise. */
export function formatRate(rate: number) {
  return `$${Number.isInteger(rate) ? rate : rate.toFixed(2)}`
}
