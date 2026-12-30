/** The few WebGL 2 calls the globe needs. */
export interface Program {
  use: () => void;
  /** a value for the shader: numbers (1 to 4 of them, or a list), or the number of a texture */
  set: (name: string, value: number | ArrayLike<number>) => void;
  texture: (name: string, units: number | number[]) => void;
}

export function program(gl: WebGL2RenderingContext, vertex: string, pixel: string): Program {
  const made = gl.createProgram()!;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, pixel],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(made);
  if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) {
    const notes = (gl.getAttachedShaders(made) || []).map((shader) => gl.getShaderInfoLog(shader)).join('\n');
    throw new Error(`The globe could not be prepared: ${notes || gl.getProgramInfoLog(made)}`);
  }
  const places = new Map<string, WebGLUniformLocation | null>();
  const place = (name: string) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
    return places.get(name) ?? null;
  };
  return {
    use: () => gl.useProgram(made),
    set: (name, value) => {
      if (typeof value === 'number') gl.uniform1f(place(name), value);
      else if (value.length === 2) gl.uniform2fv(place(name), value as Float32Array);
      else if (value.length === 3) gl.uniform3fv(place(name), value as Float32Array);
      else if (value.length === 4) gl.uniform4fv(place(name), value as Float32Array);
    },
    texture: (name, units) => {
      if (typeof units === 'number') gl.uniform1i(place(name), units);
      else gl.uniform1iv(place(name), units);
    },
  };
}

export function fillTexture(gl: WebGL2RenderingContext, texture: WebGLTexture, unit: number, picture: TexImageSource, smooth = true) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  if (!smooth) return;
  gl.generateMipmap(gl.TEXTURE_2D);
  const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
  if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
}

/** A picture that ships with the app, decoded without premultiplying, so its soft edge keeps its colours. */
export async function loadPicture(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const answer = await fetch(url, { signal });
  if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
  return createImageBitmap(await answer.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}
