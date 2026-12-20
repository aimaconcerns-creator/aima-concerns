'use client';

export default function PrintButton() {
  return (
    <button
      onClick={() => window.print()}
      className="rounded-xl bg-[#0d3b47] px-5 py-3 font-semibold text-white"
    >
      Print / Save as PDF
    </button>
  );
}
