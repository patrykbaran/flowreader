// Draws the tile for the television's home screen (320 x 180) with the reader's own font.
import { webkit } from '@playwright/test'
import { readFileSync } from 'node:fs'
const font = readFileSync(process.argv[2]).toString('base64'), b = await webkit.launch(), p = await b.newPage({ viewport: { width: 320, height: 180 } })
await p.setContent(`<style>@font-face{font-family:L;src:url(data:font/woff2;base64,${font})}body{margin:0;height:180px;background:#000;color:#cfc6b8;font:600 44px L;display:grid;place-items:center}</style>FlowReader`)
await p.evaluate(() => document.fonts.load('600 44px L')); await p.screenshot({ path: process.argv[3] }); await b.close()
