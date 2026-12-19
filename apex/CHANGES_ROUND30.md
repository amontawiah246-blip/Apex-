# Round 30 – TradingView-style scroll picker for pair and timeframe
- Scrolling the pair chip (bottom-left of the chart) or the timeframe chip now raises a frosted white panel over the chart with the list sliding past, the item under your finger large and bold in the middle, the others fading out above and below. It follows the finger smoothly and fades about half a second after you stop. Works in light and dark mode.
- Selection logic is unchanged: it still opens the pair / timeframe where you stop. Tap still opens search / the full timeframe list.
- New file src/components/layout/WheelPopup.tsx, used by SymbolWheel.tsx and TimeframeWheel.tsx.
- Not tested on a real phone (the build machine has no touch screen): check the position of the panel above the bar and the blur strength.
