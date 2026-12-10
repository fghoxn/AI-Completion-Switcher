#!/usr/bin/env python3
"""Build a .vsix without npm/node tooling (works on any machine with python3).

Layout produced (VS Code >= 1.90 understands it):

  extension.vsixmanifest
  [Content_Types].xml
  extension/package.json
  extension/package.nls.json
  extension/extension.js
  extension/src/*.js
  extension/media/*.svg
  extension/README.md
  extension/CHANGELOG.md
  extension/LICENSE.txt

Usage:
  python3 scripts/package_vsix.py            # writes ai-completion-switcher-<version>.vsix
  python3 scripts/package_vsix.py out.vsix   # custom output path
"""

import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

CONTENT_TYPES = """<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json" />
  <Default Extension=".js" ContentType="application/javascript" />
  <Default Extension=".md" ContentType="text/markdown" />
  <Default Extension=".txt" ContentType="text/plain" />
  <Default Extension=".svg" ContentType="image/svg+xml" />
  <Default Extension=".xml" ContentType="text/xml" />
  <Default Extension=".vsixmanifest" ContentType="text/xml" />
</Types>
"""

MANIFEST = """<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="{name}" Version="{version}" Publisher="{publisher}" />
    <DisplayName>{display_name}</DisplayName>
    <Description xml:space="preserve">{description}</Description>
    <Tags>{tags}</Tags>
    <Categories>{categories}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="{engine}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="zh-cn" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.svg" Addressable="true" />
  </Assets>
</PackageManifest>
"""

INCLUDE = [
    'extension.js',
    'package.json',
    'package.nls.json',
    'package.nls.zh-cn.json',
    'README.md',
    'CHANGELOG.md',
]
INCLUDE_DIRS = ['src', 'media']


def escape(value):
    return (
        str(value)
        .replace('&', '&amp;')
        .replace('<', '&lt;')
        .replace('>', '&gt;')
        .replace('"', '&quot;')
    )


def collect_files():
    files = []
    for name in INCLUDE:
        path = os.path.join(ROOT, name)
        if os.path.exists(path):
            files.append((name, path))
    for directory in INCLUDE_DIRS:
        base = os.path.join(ROOT, directory)
        for current, _dirs, names in os.walk(base):
            for name in sorted(names):
                full = os.path.join(current, name)
                rel = os.path.relpath(full, ROOT)
                files.append((rel, full))
    return files


def build(output):
    with open(os.path.join(ROOT, 'package.json'), encoding='utf-8') as handle:
        pkg = json.load(handle)

    manifest = MANIFEST.format(
        name=escape(pkg['name']),
        version=escape(pkg['version']),
        publisher=escape(pkg['publisher']),
        display_name=escape(pkg.get('displayName', pkg['name'])),
        description=escape(pkg.get('description', '')),
        tags=escape(','.join(pkg.get('keywords', []))),
        categories=escape(','.join(pkg.get('categories', ['Other']))),
        engine=escape(pkg.get('engines', {}).get('vscode', '^1.90.0')),
    )

    files = collect_files()
    license_path = os.path.join(ROOT, 'LICENSE')
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('[Content_Types].xml', CONTENT_TYPES)
        archive.writestr('extension.vsixmanifest', manifest)
        for rel, full in files:
            with open(full, 'rb') as handle:
                archive.writestr('extension/' + rel.replace(os.sep, '/'), handle.read())
        if os.path.exists(license_path):
            with open(license_path, 'rb') as handle:
                archive.writestr('extension/LICENSE.txt', handle.read())

    size = os.path.getsize(output)
    print(f'packaged {output} ({size} bytes, {len(files)} extension files)')


def main():
    if len(sys.argv) > 1:
        output = os.path.abspath(sys.argv[1])
    else:
        with open(os.path.join(ROOT, 'package.json'), encoding='utf-8') as handle:
            version = json.load(handle)['version']
        output = os.path.join(
            os.path.dirname(ROOT),
            f'ai-completion-switcher-{version}.vsix',
        )
    build(output)


if __name__ == '__main__':
    main()
