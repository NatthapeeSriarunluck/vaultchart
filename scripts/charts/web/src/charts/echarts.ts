// The chart library, with only the parts that are used: each one adds to the download. Nothing imports this file but `load` in library.ts,
// which fetches it when a chart needs it. Legend, tooltip, crosshair and markers are our own (SeriesPlot.tsx).
import { LineChart } from 'echarts/charts';
import { GridSimpleComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';

use([CanvasRenderer, GridSimpleComponent]);
use(LineChart);          // one line for each kind of chart

export { init };
