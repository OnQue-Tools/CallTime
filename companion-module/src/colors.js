import { combineRgb } from '@companion-module/base'

export const COLOR = {
	white: combineRgb(255, 255, 255),
	black: combineRgb(0, 0, 0),
	grey: combineRgb(40, 40, 44),
	green: combineRgb(46, 204, 113),
	orange: combineRgb(230, 126, 34),
	yellow: combineRgb(241, 196, 15),
	red: combineRgb(231, 76, 60),
	darkRed: combineRgb(120, 30, 24),
	darkGreen: combineRgb(20, 90, 50),
}

export const BAND_STYLE = {
	green: { bgcolor: COLOR.green, color: COLOR.black },
	orange: { bgcolor: COLOR.orange, color: COLOR.black },
	yellow: { bgcolor: COLOR.yellow, color: COLOR.black },
	red: { bgcolor: COLOR.red, color: COLOR.white },
}
