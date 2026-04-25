(function() { // module pattern

  //-------------------------------------------------------------------------
  // POLYFILLS
  //-------------------------------------------------------------------------
  
  if (!window.requestAnimationFrame) { // http://paulirish.com/2011/requestanimationframe-for-smart-animating/
    window.requestAnimationFrame = window.webkitRequestAnimationFrame || 
                                   window.mozRequestAnimationFrame    || 
                                   window.oRequestAnimationFrame      || 
                                   window.msRequestAnimationFrame     || 
                                   function(callback, element) {
                                     window.setTimeout(callback, 1000 / 60);
                                   }
  }

  //-------------------------------------------------------------------------
  // UTILITIES
  //-------------------------------------------------------------------------
  
  function timestamp() {
    return window.performance && window.performance.now ? window.performance.now() : new Date().getTime();
  }
  
  function bound(x, min, max) {
    return Math.max(min, Math.min(max, x));
  }

  function get(url, onsuccess) {
    var request = new XMLHttpRequest();
    request.onreadystatechange = function() {
      if ((request.readyState == 4) && (request.status == 200))
        onsuccess(request);
    }
    request.open("GET", url, true);
    request.send();
  }

  function overlap(x1, y1, w1, h1, x2, y2, w2, h2) {
    return !(((x1 + w1 - 1) < x2) ||
             ((x2 + w2 - 1) < x1) ||
             ((y1 + h1 - 1) < y2) ||
             ((y2 + h2 - 1) < y1))
  }
  
  function rand(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function randFloat(min, max) {
    return Math.random() * (max - min) + min;
  }
  
  //-------------------------------------------------------------------------
  // GAME CONSTANTS AND VARIABLES
  //-------------------------------------------------------------------------
  
  var MAP      = { tw: 64, th: 48 },
      TILE     = 32,
      METER    = TILE,
      GRAVITY  = 9.8 * 6,
      MAXDX    = 15,
      MAXDY    = 60,
      ACCEL    = 1/2,
      FRICTION = 1/6,
      IMPULSE  = 1500,
      COLOR    = { BLACK: '#000000', YELLOW: '#ECD078', BRICK: '#D95B43', PINK: '#C02942', PURPLE: '#542437', GREY: '#333', SLATE: '#53777A', GOLD: 'gold', WHITE: '#FFFFFF' },
      COLORS   = [ COLOR.YELLOW, COLOR.BRICK, COLOR.PINK, COLOR.PURPLE, COLOR.GREY ],
      KEY      = { SPACE: 32, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
      
  var fps      = 60,
      step     = 1/fps,
      canvas   = document.getElementById('canvas'),
      ctx      = canvas.getContext('2d'),
      width    = canvas.width  = MAP.tw * TILE,
      height   = canvas.height = MAP.th * TILE,
      player   = {},
      monsters = [],
      treasure = [],
      cells    = [],
      scorePopups = [],
      
      // 游戏状态变量
      gameState = {
        level: 1,
        totalScore: 0,
        levelScore: 0,
        targetScore: 0,
        monstersKilled: 0,
        totalMonsters: 0,
        isPaused: false,
        levelTransition: false
      };
  
  var t2p      = function(t)     { return t*TILE;                  },
      p2t      = function(p)     { return Math.floor(p/TILE);      },
      cell     = function(x,y)   { return tcell(p2t(x),p2t(y));    },
      tcell    = function(tx,ty) { return cells[tx + (ty*MAP.tw)]; };
  
  
  //-------------------------------------------------------------------------
  // PROCEDURAL LEVEL GENERATION - 确保可达性
  //-------------------------------------------------------------------------
  
  // 玩家最大跳跃高度（瓦片数）
  var MAX_JUMP_HEIGHT = 5;
  // 玩家最大跳跃水平距离（瓦片数）
  var MAX_JUMP_DISTANCE = 6;
  
  function generateLevel(level) {
    cells = [];
    monsters = [];
    treasure = [];
    scorePopups = [];
    
    // 初始化空地图
    for (var i = 0; i < MAP.tw * MAP.th; i++) {
      cells[i] = 0;
    }
    
    // 难度参数
    var difficulty = Math.min(level, 20);
    var monsterCount = 3 + Math.floor(difficulty * 1.2);
    var treasureCount = 5 + Math.floor(difficulty * 0.8);
    var targetBase = 50 + level * 30;
    
    // 设置目标分数
    gameState.targetScore = targetBase + rand(0, level * 20);
    gameState.levelScore = 0;
    gameState.monstersKilled = 0;
    gameState.totalMonsters = monsterCount;
    
    // 所有平台列表
    var platforms = [];
    // 标记已使用的位置
    var usedPositions = {};
    // 标记可达的平台位置
    var reachablePlatforms = [];
    
    // 边界墙（左右两侧）- 全高度，确保玩家不会掉出地图
    for (var y = 0; y < MAP.th; y++) {
      cells[0 + y * MAP.tw] = 5;
      cells[(MAP.tw - 1) + y * MAP.tw] = 5;
    }
    
    // 玩家起始位置（左下角安全区域）
    var playerStartX = 3;
    var playerStartY = MAP.th - 4;
    
    // 创建底部主平台 - 从左墙到右墙，完全连接，不留缝隙
    var bottomPlatform = {
      x: 0,
      y: MAP.th - 2,
      length: MAP.tw,
      color: rand(1, 4)
    };
    platforms.push(bottomPlatform);
    reachablePlatforms.push(0); // 底部平台是可达的
    
    // 渲染底部平台
    for (var px = bottomPlatform.x; px < bottomPlatform.x + bottomPlatform.length; px++) {
      if (px >= 0 && px < MAP.tw) {
        cells[px + bottomPlatform.y * MAP.tw] = bottomPlatform.color;
        usedPositions[px + ',' + bottomPlatform.y] = true;
      }
    }
    
    // 玩家需要的最小跳跃空间（瓦片数）
    var MIN_JUMP_SPACE = 5;
    
    // 从底部向上逐层生成平台 - 确保每层都能从下一层到达，且有足够跳跃空间
    var layers = 6 + Math.floor(difficulty / 2);
    var platformsPerLayer = 2 + Math.floor(difficulty / 4);
    
    // 每层的Y坐标
    var layerYs = [];
    var currentY = bottomPlatform.y;
    
    for (var layer = 1; layer < layers; layer++) {
      // 每层之间的垂直距离：至少 MIN_JUMP_SPACE + 1 个瓦片，确保怪物上方有足够空间
      // 玩家需要从上方跳踩怪物，所以怪物上方至少需要5个瓦片空间
      var minGap = MIN_JUMP_SPACE + 1;
      var maxGap = minGap + 1;
      var verticalGap = rand(minGap, maxGap);
      currentY -= verticalGap;
      // 确保不会太高
      if (currentY < 6) break;
      layerYs.push(currentY);
    }
    
    // 在每层生成平台
    for (var layerIdx = 0; layerIdx < layerYs.length; layerIdx++) {
      var layerY = layerYs[layerIdx];
      var layerPlatforms = [];
      
      // 决定这层要生成的平台数量
      var numPlatforms = Math.min(platformsPerLayer, 3 + rand(0, 1));
      
      // 生成平台 - 确保与下层有水平重叠
      for (var p = 0; p < numPlatforms; p++) {
        var placed = false;
        var attempts = 0;
        
        while (!placed && attempts < 30) {
          // 平台长度
          var platLength = rand(4, 7);
          
          // 计算X位置范围 - 确保与下层某个平台有重叠
          var platX = rand(3, MAP.tw - platLength - 4);
          
          // 检查是否与已存在的平台重叠
          var overlaps = false;
          for (var checkX = platX - 1; checkX < platX + platLength + 1; checkX++) {
            if (usedPositions[checkX + ',' + layerY]) {
              overlaps = true;
              break;
            }
          }
          
          if (!overlaps) {
            // 检查是否可以从下层的某个平台跳上来
            var canReach = false;
            
            // 检查下层的所有平台
            var lowerLayerY = layerIdx === 0 ? bottomPlatform.y : layerYs[layerIdx - 1];
            
            for (var checkPlatIdx = 0; checkPlatIdx < platforms.length; checkPlatIdx++) {
              var checkPlat = platforms[checkPlatIdx];
              
              // 只检查高度差在跳跃范围内的平台
              var heightDiff = checkPlat.y - layerY;
              if (heightDiff > 0 && heightDiff <= MAX_JUMP_HEIGHT + 1) {
                // 检查水平距离是否在跳跃范围内
                // 计算两个平台的水平重叠或距离
                var platEnd = platX + platLength - 1;
                var checkEnd = checkPlat.x + checkPlat.length - 1;
                
                // 检查是否有水平重叠或距离足够近
                var hasOverlap = !(platEnd < checkPlat.x || checkEnd < platX);
                
                if (hasOverlap) {
                  canReach = true;
                  break;
                }
                
                // 或者水平距离在跳跃范围内
                var horizontalDist = Math.min(
                  Math.abs(platX - checkEnd),
                  Math.abs(checkPlat.x - platEnd)
                );
                
                if (horizontalDist <= MAX_JUMP_DISTANCE) {
                  canReach = true;
                  break;
                }
              }
            }
            
            if (canReach) {
              var newPlatform = {
                x: platX,
                y: layerY,
                length: platLength,
                color: rand(1, 4)
              };
              
              layerPlatforms.push(newPlatform);
              platforms.push(newPlatform);
              
              // 标记为可达
              reachablePlatforms.push(platforms.length - 1);
              
              // 渲染到cells
              for (var px = platX; px < platX + platLength; px++) {
                if (px >= 0 && px < MAP.tw) {
                  cells[px + layerY * MAP.tw] = newPlatform.color;
                  usedPositions[px + ',' + layerY] = true;
                }
              }
              
              placed = true;
            }
          }
          attempts++;
        }
      }
    }
    
    // 添加一些连接平台，增加路径多样性
    // 注意：连接平台不能在下方平台上方太近，否则怪物会被卡住
    for (var conn = 0; conn < 2 + Math.floor(difficulty / 4); conn++) {
      var attempts = 0;
      var placed = false;
      
      while (!placed && attempts < 30) {
        // 随机选择一个Y位置，但必须在现有层之间
        var connY = rand(8, MAP.th - 10);
        
        // 检查这个Y位置是否太靠近任何现有平台（特别是下方有平台的情况）
        var tooCloseToAnyPlatform = false;
        var tooCloseAbove = false;
        
        for (var pIdx = 0; pIdx < platforms.length; pIdx++) {
          var p = platforms[pIdx];
          var yDiff = p.y - connY;
          
          // 如果连接平台在现有平台上方
          if (yDiff > 0 && yDiff < MIN_JUMP_SPACE + 2) {
            // 检查是否有水平重叠
            var connLenTemp = rand(3, 5);
            var connXTemp = rand(2, MAP.tw - connLenTemp - 3);
            var connEndTemp = connXTemp + connLenTemp - 1;
            var pEnd = p.x + p.length - 1;
            
            var hasOverlap = !(connEndTemp < p.x || pEnd < connXTemp);
            
            // 如果有水平重叠且距离太近，会导致下方平台无法生成怪物
            if (hasOverlap && yDiff < MIN_JUMP_SPACE + 2) {
              tooCloseToAnyPlatform = true;
              break;
            }
          }
        }
        
        if (tooCloseToAnyPlatform) {
          attempts++;
          continue;
        }
        
        // 现在尝试放置连接平台
        var connLength = rand(3, 5);
        var connX = rand(2, MAP.tw - connLength - 3);
        
        // 检查是否重叠
        var overlaps = false;
        for (var checkX = connX - 1; checkX < connX + connLength + 1; checkX++) {
          if (usedPositions[checkX + ',' + connY]) {
            overlaps = true;
            break;
          }
        }
        
        if (!overlaps) {
          // 检查是否可达
          var canReach = false;
          for (var rpIdx = 0; rpIdx < reachablePlatforms.length; rpIdx++) {
            var rp = platforms[reachablePlatforms[rpIdx]];
            var hDiff = rp.y - connY;
            
            if (hDiff > 0 && hDiff <= MAX_JUMP_HEIGHT + 1) {
              var connEnd = connX + connLength - 1;
              var rpEnd = rp.x + rp.length - 1;
              
              var hasOverlap = !(connEnd < rp.x || rpEnd < connX);
              
              // 确保不会在下方平台正上方太近且有重叠的位置
              if (hasOverlap && hDiff < MIN_JUMP_SPACE + 2) {
                continue; // 跳过，这个位置会导致问题
              }
              
              if (hasOverlap) {
                canReach = true;
                break;
              }
              
              var hDist = Math.min(
                Math.abs(connX - rpEnd),
                Math.abs(rp.x - connEnd)
              );
              if (hDist <= MAX_JUMP_DISTANCE) {
                canReach = true;
                break;
              }
            }
          }
          
          if (canReach) {
            var connPlatform = {
              x: connX,
              y: connY,
              length: connLength,
              color: rand(1, 4)
            };
            
            platforms.push(connPlatform);
            reachablePlatforms.push(platforms.length - 1);
            
            for (var px = connX; px < connX + connLength; px++) {
              if (px >= 0 && px < MAP.tw) {
                cells[px + connY * MAP.tw] = connPlatform.color;
                usedPositions[px + ',' + connY] = true;
              }
            }
            
            placed = true;
          }
        }
        attempts++;
      }
    }
    
    // 生成怪物 - 只放在可达平台上，且上方有足够跳跃空间
    var placedMonsters = 0;
    var monsterAttempts = 0;
    
    while (placedMonsters < monsterCount && monsterAttempts < 150) {
      // 只从可达平台中选择
      if (reachablePlatforms.length > 0) {
        var platIdx = reachablePlatforms[rand(0, reachablePlatforms.length - 1)];
        var platform = platforms[platIdx];
        
        // 不在最底部平台生成怪物（太简单）
        if (platform.y >= MAP.th - 3 && placedMonsters > 0) {
          monsterAttempts++;
          continue;
        }
        
        var monsterX = platform.x + rand(1, platform.length - 2);
        var monsterY = platform.y - 1;
        
        // 检查是否在玩家起始区域附近
        var tooCloseToStart = Math.abs(monsterX - playerStartX) < 5 && Math.abs(monsterY - playerStartY) < 5;
        
        if (tooCloseToStart) {
          monsterAttempts++;
          continue;
        }
        
        // 检查怪物上方是否有足够的跳跃空间
        // 玩家需要从上方跳踩怪物，所以怪物上方至少需要 MIN_JUMP_SPACE 个瓦片的空间
        var hasEnoughSpaceAbove = true;
        
        // 检查怪物上方 MIN_JUMP_SPACE 个瓦片范围内是否有平台
        for (var checkY = monsterY - 1; checkY >= Math.max(0, monsterY - MIN_JUMP_SPACE); checkY--) {
          // 检查怪物X位置及其附近（因为怪物会左右移动）
          for (var checkOffset = -1; checkOffset <= 1; checkOffset++) {
            var checkX = monsterX + checkOffset;
            if (checkX >= 0 && checkX < MAP.tw) {
              if (cells[checkX + checkY * MAP.tw] > 0) {
                hasEnoughSpaceAbove = false;
                break;
              }
            }
          }
          if (!hasEnoughSpaceAbove) break;
        }
        
        if (!hasEnoughSpaceAbove) {
          monsterAttempts++;
          continue;
        }
        
        // 检查平台是否足够长让怪物移动
        if (monsterY > 0 && monsterY < MAP.th - 3 && platform.length >= 3) {
          monsters.push(setupEntity({
            x: t2p(monsterX),
            y: t2p(monsterY),
            type: 'monster',
            properties: {
              maxdx: rand(4, 6 + Math.floor(difficulty / 2)),
              left: Math.random() > 0.5,
              right: Math.random() <= 0.5
            }
          }));
          placedMonsters++;
        }
      }
      monsterAttempts++;
    }
    
    // 生成宝藏 - 只放在可达位置
    var placedTreasure = 0;
    var treasureAttempts = 0;
    
    while (placedTreasure < treasureCount && treasureAttempts < 100) {
      var treasureX, treasureY;
      
      if (Math.random() > 0.4 && reachablePlatforms.length > 0) {
        // 放在可达平台上
        var tPlatIdx = reachablePlatforms[rand(0, reachablePlatforms.length - 1)];
        var tPlat = platforms[tPlatIdx];
        treasureX = tPlat.x + rand(1, tPlat.length - 2);
        treasureY = tPlat.y - 1;
      } else {
        // 放在空中，但确保下方有可达平台
        var foundValid = false;
        var airAttempts = 0;
        
        while (!foundValid && airAttempts < 20) {
          treasureX = rand(3, MAP.tw - 4);
          treasureY = rand(5, MAP.th - 6);
          
          // 检查下方是否有可达平台（在跳跃范围内）
          var hasReachablePlatformBelow = false;
          
          for (var rpIdx = 0; rpIdx < reachablePlatforms.length; rpIdx++) {
            var rp = platforms[reachablePlatforms[rpIdx]];
            
            // 平台在宝藏下方
            if (rp.y > treasureY && rp.y - treasureY <= MAX_JUMP_HEIGHT + 2) {
              // 检查水平对齐
              if (treasureX >= rp.x && treasureX < rp.x + rp.length) {
                hasReachablePlatformBelow = true;
                break;
              }
            }
          }
          
          if (hasReachablePlatformBelow) {
            foundValid = true;
          }
          airAttempts++;
        }
        
        if (!foundValid) {
          treasureAttempts++;
          continue;
        }
      }
      
      // 检查是否有效位置
      var validTreasurePos = true;
      
      // 检查是否与怪物重叠
      for (var m = 0; m < monsters.length; m++) {
        if (p2t(monsters[m].x) == treasureX && p2t(monsters[m].y) == treasureY) {
          validTreasurePos = false;
          break;
        }
      }
      
      // 检查是否与已放置的宝藏重叠
      for (var t = 0; t < treasure.length; t++) {
        if (p2t(treasure[t].x) == treasureX && p2t(treasure[t].y) == treasureY) {
          validTreasurePos = false;
          break;
        }
      }
      
      if (validTreasurePos) {
        treasure.push(setupEntity({
          x: t2p(treasureX),
          y: t2p(treasureY),
          type: 'treasure',
          properties: {}
        }));
        placedTreasure++;
      }
      treasureAttempts++;
    }
    
    // 设置玩家
    player = setupEntity({
      x: t2p(playerStartX),
      y: t2p(playerStartY),
      type: 'player',
      properties: {}
    });
    player.killed = player.collected = 0;
  }
  
  //-------------------------------------------------------------------------
  // UPDATE LOOP
  //-------------------------------------------------------------------------

  function onkey(ev, key, down) {
    switch(key) {
      case KEY.LEFT:  player.left  = down; ev.preventDefault(); return false;
      case KEY.RIGHT: player.right = down; ev.preventDefault(); return false;
      case KEY.SPACE: player.jump  = down; ev.preventDefault(); return false;
    }
  }
  
  function update(dt) {
    if (gameState.levelTransition) return;
    
    updatePlayer(dt);
    updateMonsters(dt);
    updateScorePopups(dt);
    checkTreasure();
    checkLevelComplete();
  }

  function updatePlayer(dt) {
    updateEntity(player, dt);
  }

  function updateMonsters(dt) {
    var n, max;
    for(n = 0, max = monsters.length ; n < max ; n++)
      updateMonster(monsters[n], dt);
  }

  function updateMonster(monster, dt) {
    if (!monster.dead) {
      updateEntity(monster, dt);
      if (overlap(player.x, player.y, TILE, TILE, monster.x, monster.y, TILE, TILE)) {
        if ((player.dy > 0) && (monster.y - player.y > TILE/2))
          killMonster(monster);
        else
          killPlayer(player);
      }
    }
  }

  function checkTreasure() {
    var n, max, t;
    for(n = 0, max = treasure.length ; n < max ; n++) {
      t = treasure[n];
      if (!t.collected && overlap(player.x, player.y, TILE, TILE, t.x, t.y, TILE, TILE))
        collectTreasure(t);
    }
  }

  function killMonster(monster) {
    player.killed++;
    monster.dead = true;
    gameState.monstersKilled++;
    
    // 添加分数 (1-5分)
    var points = rand(1, 5);
    gameState.levelScore += points;
    gameState.totalScore += points;
    
    // 创建分数弹出效果
    scorePopups.push({
      x: monster.x + TILE/2,
      y: monster.y,
      points: points,
      life: 1.0,
      vy: -50
    });
  }

  function killPlayer(player) {
    player.x = player.start.x;
    player.y = player.start.y;
    player.dx = player.dy = 0;
  }

  function collectTreasure(t) {
    player.collected++;
    t.collected = true;
    
    // 宝藏也给分
    var points = rand(2, 5);
    gameState.levelScore += points;
    gameState.totalScore += points;
    
    scorePopups.push({
      x: t.x + TILE/2,
      y: t.y,
      points: points,
      life: 1.0,
      vy: -50
    });
  }

  function updateScorePopups(dt) {
    for (var i = scorePopups.length - 1; i >= 0; i--) {
      var popup = scorePopups[i];
      popup.y += popup.vy * dt;
      popup.life -= dt * 1.5;
      
      if (popup.life <= 0) {
        scorePopups.splice(i, 1);
      }
    }
  }
  
  function checkLevelComplete() {
    // 检查是否达到目标分数或消灭所有怪物
    var allMonstersDead = gameState.monstersKilled >= gameState.totalMonsters;
    var targetReached = gameState.levelScore >= gameState.targetScore;
    
    if ((allMonstersDead || targetReached) && !gameState.levelTransition) {
      levelComplete();
    }
  }
  
  function levelComplete() {
    gameState.levelTransition = true;
    gameState.level++;
    
    // 短暂延迟后生成新关卡
    setTimeout(function() {
      generateLevel(gameState.level);
      gameState.levelTransition = false;
    }, 1500);
  }

  function updateEntity(entity, dt) {
    var wasleft    = entity.dx  < 0,
        wasright   = entity.dx  > 0,
        falling    = entity.falling,
        friction   = entity.friction * (falling ? 0.5 : 1),
        accel      = entity.accel    * (falling ? 0.5 : 1);
  
    entity.ddx = 0;
    entity.ddy = entity.gravity;
  
    if (entity.left)
      entity.ddx = entity.ddx - accel;
    else if (wasleft)
      entity.ddx = entity.ddx + friction;
  
    if (entity.right)
      entity.ddx = entity.ddx + accel;
    else if (wasright)
      entity.ddx = entity.ddx - friction;
  
    if (entity.jump && !entity.jumping && !falling) {
      entity.ddy = entity.ddy - entity.impulse;
      entity.jumping = true;
    }
  
    entity.x  = entity.x  + (dt * entity.dx);
    entity.y  = entity.y  + (dt * entity.dy);
    entity.dx = bound(entity.dx + (dt * entity.ddx), -entity.maxdx, entity.maxdx);
    entity.dy = bound(entity.dy + (dt * entity.ddy), -entity.maxdy, entity.maxdy);
  
    if ((wasleft  && (entity.dx > 0)) ||
        (wasright && (entity.dx < 0))) {
      entity.dx = 0;
    }
  
    var tx        = p2t(entity.x),
        ty        = p2t(entity.y),
        nx        = entity.x%TILE,
        ny        = entity.y%TILE,
        cell      = tcell(tx,     ty),
        cellright = tcell(tx + 1, ty),
        celldown  = tcell(tx,     ty + 1),
        celldiag  = tcell(tx + 1, ty + 1);
  
    if (entity.dy > 0) {
      if ((celldown && !cell) ||
          (celldiag && !cellright && nx)) {
        entity.y = t2p(ty);
        entity.dy = 0;
        entity.falling = false;
        entity.jumping = false;
        ny = 0;
      }
    }
    else if (entity.dy < 0) {
      if ((cell      && !celldown) ||
          (cellright && !celldiag && nx)) {
        entity.y = t2p(ty + 1);
        entity.dy = 0;
        cell      = celldown;
        cellright = celldiag;
        ny        = 0;
      }
    }
  
    if (entity.dx > 0) {
      if ((cellright && !cell) ||
          (celldiag  && !celldown && ny)) {
        entity.x = t2p(tx);
        entity.dx = 0;
      }
    }
    else if (entity.dx < 0) {
      if ((cell     && !cellright) ||
          (celldown && !celldiag && ny)) {
        entity.x = t2p(tx + 1);
        entity.dx = 0;
      }
    }

    if (entity.monster) {
      if (entity.left && (cell || !celldown)) {
        entity.left = false;
        entity.right = true;
      }      
      else if (entity.right && (cellright || !celldiag)) {
        entity.right = false;
        entity.left  = true;
      }
    }
  
    entity.falling = ! (celldown || (nx && celldiag));
  
  }

  //-------------------------------------------------------------------------
  // RENDERING
  //-------------------------------------------------------------------------
  
  function render(ctx, frame, dt) {
    // 用纯色填充背景，避免任何残留色块
    ctx.fillStyle = COLOR.BLACK;
    ctx.fillRect(0, 0, width, height);
    
    renderMap(ctx);
    renderTreasure(ctx, frame);
    renderPlayer(ctx, dt);
    renderMonsters(ctx, dt);
    renderScorePopups(ctx);
    renderUI(ctx);
    
    if (gameState.levelTransition) {
      renderLevelComplete(ctx);
    }
  }

  function renderMap(ctx) {
    var x, y, cell;
    for(y = 0 ; y < MAP.th ; y++) {
      for(x = 0 ; x < MAP.tw ; x++) {
        cell = tcell(x, y);
        if (cell) {
          ctx.fillStyle = COLORS[cell - 1];
          ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        }
      }
    }
  }

  function renderPlayer(ctx, dt) {
    ctx.fillStyle = COLOR.YELLOW;
    ctx.fillRect(player.x + (player.dx * dt), player.y + (player.dy * dt), TILE, TILE);
  }

  function renderMonsters(ctx, dt) {
    ctx.fillStyle = COLOR.SLATE;
    var n, max, monster;
    for(n = 0, max = monsters.length ; n < max ; n++) {
      monster = monsters[n];
      if (!monster.dead)
        ctx.fillRect(monster.x + (monster.dx * dt), monster.y + (monster.dy * dt), TILE, TILE);
    }
  }

  function renderTreasure(ctx, frame) {
    ctx.fillStyle   = COLOR.GOLD;
    ctx.globalAlpha = 0.25 + tweenTreasure(frame, 60);
    var n, max, t;
    for(n = 0, max = treasure.length ; n < max ; n++) {
      t = treasure[n];
      if (!t.collected)
        ctx.fillRect(t.x, t.y + TILE/3, TILE, TILE*2/3);
    }
    ctx.globalAlpha = 1;
  }
  
  function renderScorePopups(ctx) {
    ctx.font = 'bold 28px Arial';
    ctx.textAlign = 'center';
    
    for (var i = 0; i < scorePopups.length; i++) {
      var popup = scorePopups[i];
      ctx.globalAlpha = popup.life;
      ctx.fillStyle = COLOR.GOLD;
      ctx.strokeStyle = COLOR.BLACK;
      ctx.lineWidth = 3;
      
      var text = '+' + popup.points;
      ctx.strokeText(text, popup.x, popup.y);
      ctx.fillText(text, popup.x, popup.y);
    }
    ctx.globalAlpha = 1;
  }
  
  function renderUI(ctx) {
    ctx.font = 'bold 28px Arial';
    ctx.textAlign = 'right';
    ctx.lineWidth = 4;
    
    // 右上角UI - 增加间距
    var uiX = width - 30;
    var uiY = 45;
    
    // 总得分
    ctx.fillStyle = COLOR.WHITE;
    ctx.strokeStyle = COLOR.BLACK;
    var scoreText = '总分: ' + gameState.totalScore;
    ctx.strokeText(scoreText, uiX, uiY);
    ctx.fillText(scoreText, uiX, uiY);
    
    // 关卡
    uiY += 40;
    var levelText = '第 ' + gameState.level + ' 关';
    ctx.strokeText(levelText, uiX, uiY);
    ctx.fillText(levelText, uiX, uiY);
    
    // 目标分数
    uiY += 40;
    var targetText = '目标: ' + gameState.levelScore + '/' + gameState.targetScore;
    ctx.fillStyle = gameState.levelScore >= gameState.targetScore ? COLOR.GOLD : COLOR.WHITE;
    ctx.strokeText(targetText, uiX, uiY);
    ctx.fillText(targetText, uiX, uiY);
    
    // 怪物进度
    uiY += 40;
    var monsterText = '怪物: ' + gameState.monstersKilled + '/' + gameState.totalMonsters;
    ctx.fillStyle = gameState.monstersKilled >= gameState.totalMonsters ? COLOR.GOLD : COLOR.WHITE;
    ctx.strokeText(monsterText, uiX, uiY);
    ctx.fillText(monsterText, uiX, uiY);
  }
  
  function renderLevelComplete(ctx) {
    // 半透明遮罩
    ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
    ctx.fillRect(0, 0, width, height);
    
    // 过关文字
    ctx.font = 'bold 56px Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = COLOR.GOLD;
    ctx.strokeStyle = COLOR.BLACK;
    ctx.lineWidth = 4;
    
    var text = '第 ' + (gameState.level - 1) + ' 关完成!';
    ctx.strokeText(text, width/2, height/2 - 30);
    ctx.fillText(text, width/2, height/2 - 30);
    
    ctx.font = 'bold 32px Arial';
    ctx.fillStyle = COLOR.WHITE;
    var subText = '准备进入第 ' + gameState.level + ' 关...';
    ctx.strokeText(subText, width/2, height/2 + 40);
    ctx.fillText(subText, width/2, height/2 + 40);
  }

  function tweenTreasure(frame, duration) {
    var half  = duration/2
        pulse = frame%duration;
    return pulse < half ? (pulse/half) : 1-(pulse-half)/half;
  }

  //-------------------------------------------------------------------------
  // SETUP
  //-------------------------------------------------------------------------
  
  function setup(map) {
    var data    = map.layers[0].data,
        objects = map.layers[1].objects,
        n, obj, entity;

    for(n = 0 ; n < objects.length ; n++) {
      obj = objects[n];
      entity = setupEntity(obj);
      switch(obj.type) {
      case "player"   : player = entity; break;
      case "monster"  : monsters.push(entity); break;
      case "treasure" : treasure.push(entity); break;
      }
    }

    cells = data;
  }

  function setupEntity(obj) {
    var entity = {};
    entity.x        = obj.x;
    entity.y        = obj.y;
    entity.dx       = 0;
    entity.dy       = 0;
    entity.gravity  = METER * (obj.properties.gravity || GRAVITY);
    entity.maxdx    = METER * (obj.properties.maxdx   || MAXDX);
    entity.maxdy    = METER * (obj.properties.maxdy   || MAXDY);
    entity.impulse  = METER * (obj.properties.impulse || IMPULSE);
    entity.accel    = entity.maxdx / (obj.properties.accel    || ACCEL);
    entity.friction = entity.maxdx / (obj.properties.friction || FRICTION);
    entity.monster  = obj.type == "monster";
    entity.player   = obj.type == "player";
    entity.treasure = obj.type == "treasure";
    entity.left     = obj.properties.left;
    entity.right    = obj.properties.right;
    entity.start    = { x: obj.x, y: obj.y }
    entity.killed = entity.collected = 0;
    return entity;
  }

  //-------------------------------------------------------------------------
  // THE GAME LOOP
  //-------------------------------------------------------------------------
  
  var counter = 0, dt = 0, now,
      last = timestamp(),
      fpsmeter = new FPSMeter({ decimals: 0, graph: true, theme: 'dark', left: '5px' });
  
  function frame() {
    fpsmeter.tickStart();
    now = timestamp();
    dt = dt + Math.min(1, (now - last) / 1000);
    while(dt > step) {
      dt = dt - step;
      update(step);
    }
    render(ctx, counter, dt);
    last = now;
    counter++;
    fpsmeter.tick();
    requestAnimationFrame(frame, canvas);
  }
  
  document.addEventListener('keydown', function(ev) { return onkey(ev, ev.keyCode, true);  }, false);
  document.addEventListener('keyup',   function(ev) { return onkey(ev, ev.keyCode, false); }, false);

  // 生成第一关开始游戏
  gameState = {
    level: 1,
    totalScore: 0,
    levelScore: 0,
    targetScore: 0,
    monstersKilled: 0,
    totalMonsters: 0,
    isPaused: false,
    levelTransition: false
  };
  
  generateLevel(1);
  frame();

})();
