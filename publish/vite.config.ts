import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({plugins:[react()],cacheDir:'.local/vite',build:{outDir:'dist',emptyOutDir:true},server:{host:'127.0.0.1',port:4856,strictPort:true,proxy:{'/api':'http://127.0.0.1:4857'}},preview:{host:'127.0.0.1',port:4856,strictPort:true}})
