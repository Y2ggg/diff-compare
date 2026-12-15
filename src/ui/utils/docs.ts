import type { OpenedFile } from '../../shared/contracts';
import type { DocState } from '../types';
import { byteLength } from './format';

export function openedToDoc(file: OpenedFile): DocState {
  return {
    path: file.path,
    name: file.name,
    text: file.text,
    savedText: file.text,
    eol: file.eol,
    encoding: file.encoding,
    encodingId: file.encodingId,
    bom: file.bom,
    size: file.size,
    modifiedAt: file.modifiedAt,
    origin: 'file',
  };
}

export function makePastedDoc(name: string, text: string, eol: DocState['eol']): DocState {
  return {
    path: null,
    name,
    text,
    savedText: null,
    eol,
    encoding: 'UTF-8',
    encodingId: 'utf8',
    bom: false,
    size: byteLength(text),
    modifiedAt: Date.now(),
    origin: 'paste',
  };
}
