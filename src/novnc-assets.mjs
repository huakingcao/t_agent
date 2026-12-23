// Compatibility adaptation to noVNC 1.7.0 (MPL-2.0).
// Android vendors can reject or never settle codec support queries. RFB must
// remain available through its image decoders when optional H.264 is unavailable.
export function adaptBrowserProbe(source){
  const probe='supportsWebCodecsH264Decode = await _checkWebCodecsH264DecodeSupport();';
  if(!source.includes(probe))throw new Error('noVNC compatibility adapter requires review after upstream update');
  return source.replace(probe,`// Modified by Tars Agent: optional codec probe is bounded and failure-safe.\n{\n    let timer;\n    try {\n        supportsWebCodecsH264Decode = await Promise.race([\n            _checkWebCodecsH264DecodeSupport().catch(() => false),\n            new Promise(resolve => { timer = setTimeout(() => resolve(false), 1200); }),\n        ]);\n    } catch { supportsWebCodecsH264Decode = false; }\n    finally { clearTimeout(timer); }\n}`);
}
