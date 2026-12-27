// Copyright 2026 Swami Chandrasekaran
// SPDX-License-Identifier: Apache-2.0
// Author: Swami Chandrasekaran
//
// Fits the diagram to the width of the window. It is drawn at 1600 by 1000.
'use strict';

const c = document.querySelector('.canvas'), b = document.querySelector('.fitbox');
function fit() { const k = Math.min(1, document.documentElement.clientWidth / 1600); c.style.transform = 'scale(' + k + ')'; b.style.height = 1000 * k + 'px'; }
addEventListener('resize', fit); fit();
