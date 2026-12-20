# ApexChart Phase 1C — Protected Renderer Verification Report

**Repository:** `/app/applet/apex` (`phase1c/drawing-ui-ux`, commit `738556c`)
**Baseline Tag:** `phase0-baseline` (`8880118`)
**Verification Command:** `git -C apex diff --stat phase0-baseline -- src/components/chart/LightweightChartCanvas.tsx src/components/chart/lwc` (0 bytes changed)

---

## 1. Integrity Conclusion

**14 of 14 protected chart renderer files remain byte-for-byte identical to the unmodified `phase0-baseline` (`8880118`).**
Zero files inside `src/components/chart/LightweightChartCanvas.tsx` or `src/components/chart/lwc/*` were edited, replaced, or reformatted during Phase 1A, Phase 1B, or Phase 1C.

---

## 2. SHA-256 Checksum Comparison Table

| Protected File | `phase0-baseline` SHA-256 | Current (`738556c`) SHA-256 | Match |
| :--- | :--- | :--- | :--- |
| `src/components/chart/LightweightChartCanvas.tsx` | `9e529027a01e9d741b73411da65ae20ec0a96fd4a60f86061f984cd735d7746e` | `9e529027a01e9d741b73411da65ae20ec0a96fd4a60f86061f984cd735d7746e` | **EXACT** |
| `src/components/chart/lwc/ChartHud.tsx` | `7cc300e12fcc3a585b5e29434f62c9f76f84746748fa601e3497c001184a8908` | `7cc300e12fcc3a585b5e29434f62c9f76f84746748fa601e3497c001184a8908` | **EXACT** |
| `src/components/chart/lwc/chartOptions.ts` | `bd71b3038e2443177d5329f63d847accc6a104186103eeee1ba8af45e2e4010d` | `bd71b3038e2443177d5329f63d847accc6a104186103eeee1ba8af45e2e4010d` | **EXACT** |
| `src/components/chart/lwc/drawingController.ts` | `8d4127efa22791a17e67bae87442cac2179ae14937e62623d2c138bd9d021373` | `8d4127efa22791a17e67bae87442cac2179ae14937e62623d2c138bd9d021373` | **EXACT** |
| `src/components/chart/lwc/drawingPrimitive.ts` | `a7872ea80eb6e32d575f02cfd54aafc3d60f881042779e41b7900bb4334801a1` | `a7872ea80eb6e32d575f02cfd54aafc3d60f881042779e41b7900bb4334801a1` | **EXACT** |
| `src/components/chart/lwc/mainSeries.ts` | `cfa12237fe4c506b1cbbb4db26c91277e1603b8673a0c956a9ed717f1cda8e32` | `cfa12237fe4c506b1cbbb4db26c91277e1603b8673a0c956a9ed717f1cda8e32` | **EXACT** |
| `src/components/chart/lwc/overlayData.ts` | `e9d56f805de349a478e4b63e2c2e771ba9c8bb618659efb92cf88dbf6fb30ebe` | `e9d56f805de349a478e4b63e2c2e771ba9c8bb618659efb92cf88dbf6fb30ebe` | **EXACT** |
| `src/components/chart/lwc/overlayRenderer.ts` | `06653fd9cb1ee5ce63ea6e1f4082153eb61291d7e3d8ce92179f2f4d00fffb4a` | `06653fd9cb1ee5ce63ea6e1f4082153eb61291d7e3d8ce92179f2f4d00fffb4a` | **EXACT** |
| `src/components/chart/lwc/pointerRouter.ts` | `508df76f83788e1de6c1e773cb55040382251b9df17c93ff5bec16e4b96c8b98` | `508df76f83788e1de6c1e773cb55040382251b9df17c93ff5bec16e4b96c8b98` | **EXACT** |
| `src/components/chart/lwc/savedView.ts` | `d1de655ac32ce14a66121c8e9478506e812279228de40f6d57a2425b9c28088d` | `d1de655ac32ce14a66121c8e9478506e812279228de40f6d57a2425b9c28088d` | **EXACT** |
| `src/components/chart/lwc/seriesFeeder.ts` | `8e433c901f1f4b72ef249c2c91a8cebc0523a7a1ec700602413962b7a56bc1e0` | `8e433c901f1f4b72ef249c2c91a8cebc0523a7a1ec700602413962b7a56bc1e0` | **EXACT** |
| `src/components/chart/lwc/straighten.ts` | `85b3a6fc32713f7df89e6ee4ca654a9c8c46696c826ed730facd834fd24b3aab` | `85b3a6fc32713f7df89e6ee4ca654a9c8c46696c826ed730facd834fd24b3aab` | **EXACT** |
| `src/components/chart/lwc/timeAdapter.ts` | `ff6c4372f5bc8fae733c8fff0bf151885c2ffa355a5c7a813e9e10b4782d1620` | `ff6c4372f5bc8fae733c8fff0bf151885c2ffa355a5c7a813e9e10b4782d1620` | **EXACT** |
| `src/components/chart/lwc/timeMapping.ts` | `03421e02a1d1f44c99e82c7686f96edbda2f6191d33823e21f5c2fe852e37231` | `03421e02a1d1f44c99e82c7686f96edbda2f6191d33823e21f5c2fe852e37231` | **EXACT** |
