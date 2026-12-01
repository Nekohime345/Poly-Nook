function normalizedResourcePath(value: string) {
  return decodeURIComponent(value.split(/[?#]/, 1)[0]).replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "").toLowerCase();
}

function fileBaseName(value: string) {
  return normalizedResourcePath(value).split("/").pop() ?? "";
}

export async function convertGltfToGlb(gltfFile: File, resourceFiles: File[]) {
  const sourceText = await gltfFile.text();
  let document: { buffers?: Array<{ uri?: string }>; images?: Array<{ uri?: string }> };
  try {
    document = JSON.parse(sourceText);
  } catch {
    throw new Error("This .gltf file is not valid JSON.");
  }

  const externalUris = [...(document.buffers ?? []), ...(document.images ?? [])]
    .map((resource) => resource.uri)
    .filter((uri): uri is string => typeof uri === "string" && !uri.startsWith("data:") && !uri.startsWith("blob:"));
  const remoteUri = externalUris.find((uri) => /^https?:\/\//i.test(uri));
  if (remoteUri) throw new Error("This .gltf uses an online resource. Download that resource and export the model again with its files together.");

  const byPath = new Map<string, File>();
  const byName = new Map<string, File>();
  for (const file of resourceFiles) {
    const relativePath = file.webkitRelativePath || file.name;
    byPath.set(normalizedResourcePath(relativePath), file);
    byName.set(file.name.toLowerCase(), file);
    byName.set(fileBaseName(relativePath), file);
  }

  const missing = externalUris.filter((uri) => {
    const path = normalizedResourcePath(uri);
    return !byPath.has(path) && !byName.has(fileBaseName(path));
  });
  if (missing.length) throw new Error(`Select the .gltf and all of its resource files. Missing: ${missing.map(fileBaseName).join(", ")}`);

  const [{ LoadingManager }, { GLTFLoader }, { GLTFExporter }] = await Promise.all([
    import("three"),
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/exporters/GLTFExporter.js"),
  ]);
  const objectUrls: string[] = [];
  try {
    const manager = new LoadingManager();
    manager.setURLModifier((url) => {
      if (/^(data|blob):/i.test(url)) return url;
      const path = normalizedResourcePath(url);
      const file = byPath.get(path) ?? byName.get(fileBaseName(path));
      if (!file) return url;
      const objectUrl = URL.createObjectURL(file);
      objectUrls.push(objectUrl);
      return objectUrl;
    });

    const loader = new GLTFLoader(manager);
    const gltf = await loader.parseAsync(sourceText, "");
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(gltf.scenes.length > 1 ? gltf.scenes : gltf.scene, {
      binary: true,
      embedImages: true,
      animations: gltf.animations,
    });
    if (!(result instanceof ArrayBuffer)) throw new Error("The converter did not create a binary GLB file.");
    const outputName = gltfFile.name.replace(/\.gltf$/i, ".glb");
    return new File([result], outputName, { type: "model/gltf-binary" });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("The converter")) throw error;
    throw new Error("Could not convert this .gltf. Check that its resources are selected and that it uses features supported by the browser converter.");
  } finally {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
  }
}
