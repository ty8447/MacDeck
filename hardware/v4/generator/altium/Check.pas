{ Opens the finished project, lets Altium check the board and the circuit, and writes what it says into altium-check.txt. }
Var Log : TStringList; Dir : String;

{ The folder that make.js wrote: the first line of job.txt next to this script, or what is typed in. }
Function Folder : String;
Var Space : IWorkspace; I : Integer; P : String; Job : TStringList;
Begin
  Result := '';
  Space := GetWorkspace;
  For I := 0 To Space.DM_ProjectCount - 1 Do
  Begin
    P := Space.DM_Projects(I).DM_ProjectFullPath;
    If FileExists(ExtractFilePath(P) + 'job.txt') Then
    Begin
      Job := TStringList.Create;
      Job.LoadFromFile(ExtractFilePath(P) + 'job.txt');
      Result := Job[0];
    End;
  End;
  If Result = '' Then Result := InputBox('Mac Deck', 'Folder with altium.txt', '');
End;

Procedure Say(S : String);
Begin
  Log.Add(S); Log.SaveToFile(Dir + '\altium-check.txt');
End;

Procedure Run;
Var
  Doc : IServerDocument; Board : IPCB_Board; It : IPCB_BoardIterator; V : IPCB_Violation;
  Space : IWorkspace; Proj : IProject; D : IDocument; C : IComponent; P : IPin; I, J, N : Integer; Pad : IPCB_Pad; Net, Named : String; Data : TStringList;
Begin
  Log := TStringList.Create;
  Dir := Folder;
  If Dir = '' Then Exit;
  Say('start');
  Data := TStringList.Create; Data.LoadFromFile(Dir + '\altium.txt');
  Named := Copy(Data[1], 6, Length(Data[1]) - 7);
  ResetParameters;
  AddStringParameter('ObjectKind', 'Project');
  AddStringParameter('FileName', Dir + '\' + Named + '.PrjPcb');
  RunProcess('WorkspaceManager:OpenObject');
  Doc := Client.OpenDocument('PCB', Dir + '\' + Named + '.PcbDoc');
  Client.ShowDocument(Doc);
  Board := PCBServer.GetCurrentPCBBoard;
  Say('board ' + Board.FileName);
  Board.RunBatchDesignRuleCheck(Dir + '\altium-rules.html', 0, False, False);
  Say('rule check done');
  It := Board.BoardIterator_Create;
  It.AddFilter_ObjectSet(MkSet(eViolationObject));
  It.AddFilter_LayerSet(AllLayers);
  It.AddFilter_Method(eProcessAll);
  N := 0;
  V := It.FirstPCBObject;
  While V <> Nil Do
  Begin
    Inc(N); Log.Add('RULE|' + V.Name + '|' + V.Description);
    V := It.NextPCBObject;
  End;
  Board.BoardIterator_Destroy(It);
  Say('faults on the board: ' + IntToStr(N));
  It := Board.BoardIterator_Create;
  It.AddFilter_ObjectSet(MkSet(ePadObject));
  It.AddFilter_LayerSet(AllLayers);
  It.AddFilter_Method(eProcessAll);
  Pad := It.FirstPCBObject;
  While Pad <> Nil Do
  Begin
    Net := ''; If Pad.Net <> Nil Then Net := Pad.Net.Name;
    If Pad.Component <> Nil Then Log.Add('PAD|' + Pad.Component.Name.Text + '|' + Pad.Name + '|' + Net);
    Pad := It.NextPCBObject;
  End;
  Board.BoardIterator_Destroy(It);
  Say('pads listed');
  Space := GetWorkspace;
  Proj := Space.DM_FocusedProject;
  Say('project ' + Proj.DM_ProjectFileName);
  Proj.DM_Compile;
  Say('compiled');
  D := Proj.DM_DocumentFlattened;
  For I := 0 To D.DM_ComponentCount - 1 Do
  Begin
    C := D.DM_Components(I);
    For J := 0 To C.DM_PinCount - 1 Do
    Begin
      P := C.DM_Pins(J);
      Log.Add('PIN|' + C.DM_PhysicalDesignator + '|' + P.DM_PinNumber + '|' + P.DM_FlattenedNetName);
    End;
  End;
  Say('pins listed');
  For I := 0 To Proj.DM_ViolationCount - 1 Do Log.Add('CIRCUIT|' + Proj.DM_Violations(I).DM_DescriptorString);
  Say('end');
End;
