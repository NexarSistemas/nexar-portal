import test from 'node:test';
import assert from 'node:assert/strict';
import { canCreateSales, commercialViews, isValidProfile, viewForRole } from '../src/auth/auth.js';

test('acepta un perfil admin activo sin vendedor vinculado', () => {
  assert.equal(isValidProfile({ rol: 'admin', activo: true, vendedor_id: null }), true);
});

test('acepta un perfil vendedor activo con vendedor vinculado', () => {
  assert.equal(isValidProfile({ rol: 'vendedor', activo: true, vendedor_id: 'uuid' }), true);
});

test('rechaza perfil ausente, inactivo o con rol inválido', () => {
  assert.equal(isValidProfile(null), false);
  assert.equal(isValidProfile({ rol: 'admin', activo: false }), false);
  assert.equal(isValidProfile({ rol: 'owner', activo: true }), false);
});

test('rechaza vendedor sin vendedor_id', () => {
  assert.equal(isValidProfile({ rol: 'vendedor', activo: true, vendedor_id: null }), false);
});

test('resuelve solo las vistas previstas para roles válidos', () => {
  assert.equal(viewForRole('admin'), 'admin');
  assert.equal(viewForRole('vendedor'), 'vendedor');
  assert.equal(viewForRole('admin_comercial'), 'admin_comercial');
  assert.equal(viewForRole('referidor'), 'referidor');
  assert.equal(viewForRole('owner'), null);
});

test('distingue gestión comercial, vendedor y referidor', () => {
  assert.equal(isValidProfile({ rol: 'admin_comercial', activo: true }), true);
  assert.equal(isValidProfile({ rol: 'referidor', activo: true, vendedor_id: 'uuid' }), true);
  assert.equal(isValidProfile({ rol: 'referidor', activo: true }), false);
  assert.equal(isValidProfile({ rol: 'admin_comercial', activo: false, vendedor_id: 'uuid' }), false);
  assert.equal(canCreateSales('admin_comercial'), true);
  assert.equal(canCreateSales('vendedor'), false);
  assert.equal(canCreateSales('referidor'), false);
  assert.deepEqual(commercialViews('referidor'), ['referidos']);
});
