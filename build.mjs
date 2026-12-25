import {build} from 'esbuild'
import {readFileSync} from 'node:fs'

const families = ['@fontsource/instrument-serif', '@fontsource-variable/inter-tight',
    '@fontsource/barlow-condensed', '@fontsource/ibm-plex-mono', 'papaparse']
const notices = families.map(f => readFileSync('node_modules/'+f+'/LICENSE','utf8')).join('\n')

await build({
    entryPoints:['dashboard.jsx'], bundle:true, minify:true,
    loader:{'.woff2':'binary','.css':'text'},
    footer:{js:'/*!\n'+notices+'\n*/'},
    outfile:'dashboard.js'
})
